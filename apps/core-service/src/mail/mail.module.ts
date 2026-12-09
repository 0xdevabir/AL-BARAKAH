import { Body, Controller, Get, Inject, Injectable, Logger, Module, Param, Post, Query } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { type AuthUser, badRequest, CurrentUser, MailError, MailService, notFound, PRISMA, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import { z } from 'zod';

const ROLES = ['CUSTOMER', 'DOCTOR', 'RIDER', 'PARTNER', 'ADMIN'] as const;
const GROUP: Record<(typeof ROLES)[number], string> = {
  CUSTOMER: 'All customers', DOCTOR: 'All doctors', RIDER: 'All riders', PARTNER: 'All partner staff', ADMIN: 'All admins',
};
/** Recipients per message are capped so one click cannot send an unbounded blast. */
const MAX_RECIPIENTS = 20_000;
/** Each worker tick sends at most this many, a few at a time, so Brevo's rate limit and the worker stay calm. */
const BATCH = 150;
const PARALLEL = 5;
const MAX_ATTEMPTS = 3;

const sendSchema = z.object({
  subject: z.string().trim().min(1, 'Add a subject').max(200),
  body: z.string().trim().min(1, 'Write a message').max(20_000),
  to: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('users'), ids: z.array(z.string().min(1)).min(1, 'Pick at least one person').max(1000) }),
    z.object({ kind: z.literal('role'), role: z.enum(ROLES) }),
    z.object({ kind: z.literal('emails'), emails: z.array(z.email('One of the addresses is not valid')).min(1, 'Add an address').max(200) }),
  ]),
});
type SendBody = z.infer<typeof sendSchema>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const fill = (s: string, name: string) => s.replace(/\{\{\s*name\s*\}\}/gi, name || 'there');

/** The admin's plain text in a simple branded layout: paragraphs kept, links clickable. */
export function mailHtml(text: string) {
  const paras = esc(text)
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0b7a5a">$1</a>'))
    .map((p) => `<p style="margin:0 0 14px">${p}</p>`)
    .join('');
  return `<!doctype html><html><body style="margin:0;background:#f3f6f8">
<div style="padding:24px 12px">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;padding:28px 28px 14px;font:15px/1.6 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f2a3d">
<div style="font-weight:700;font-size:18px;color:#0b7a5a;margin-bottom:18px">BarakaBari</div>
${paras}
</div>
<p style="text-align:center;font:12px/1.5 Arial,sans-serif;color:#7a8b97;margin:14px 0 0">BarakaBari · <a href="https://barakabari.com" style="color:#7a8b97">barakabari.com</a></p>
</div></body></html>`;
}

/** Sends queued admin mail. Runs on the worker (SERVICE_ROLE worker/all), one recipient per Brevo call. */
@Injectable()
export class MailOutbox {
  private readonly log = new Logger('MailOutbox');

  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, private readonly mail: MailService) {}

  async drain() {
    const due = await this.prisma.emailRecipient.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'asc' },
      take: BATCH,
      include: { message: { select: { subject: true, body: true } } },
    });
    if (!due.length) return;
    const touched = new Set(due.map((r) => r.messageId));
    await this.prisma.emailMessage.updateMany({ where: { id: { in: [...touched] }, status: 'QUEUED' }, data: { status: 'SENDING' } });

    for (let i = 0; i < due.length; i += PARALLEL) {
      await Promise.all(due.slice(i, i + PARALLEL).map(async (r) => {
        const subject = fill(r.message.subject, r.name);
        const text = fill(r.message.body, r.name);
        try {
          const providerId = await this.mail.deliver({ email: r.email, ...(r.name ? { name: r.name } : {}) }, subject, text, mailHtml(text));
          await this.prisma.emailRecipient.update({ where: { id: r.id }, data: { status: 'SENT', sentAt: new Date(), providerId: providerId ?? null, error: null, attempts: { increment: 1 } } });
        } catch (err) {
          const permanent = err instanceof MailError && err.permanent;
          const error = (err instanceof Error ? err.message : 'Send failed').slice(0, 500);
          const giveUp = permanent || r.attempts + 1 >= MAX_ATTEMPTS;
          await this.prisma.emailRecipient.update({ where: { id: r.id }, data: { status: giveUp ? 'FAILED' : 'PENDING', error, attempts: { increment: 1 } } });
          if (giveUp) this.log.warn(`Mail to ${r.email} failed: ${error}`);
        }
      }));
    }
    for (const id of touched) await this.settle(id);
  }

  /** Recounts a message and closes it once nobody is left to send to. */
  async settle(id: string) {
    const counts = await this.prisma.emailRecipient.groupBy({ by: ['status'], where: { messageId: id }, _count: true });
    const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
    const [sent, failed, pending] = [n('SENT'), n('FAILED'), n('PENDING')];
    const status = pending ? 'SENDING' : failed === 0 ? 'SENT' : sent === 0 ? 'FAILED' : 'PARTIAL';
    await this.prisma.emailMessage.update({ where: { id }, data: { sent, failed, status, finishedAt: pending ? null : new Date() } });
  }
}

@Controller('admin/mail')
export class MailController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, private readonly mail: MailService) {}

  /** Whether email is really wired up, for the banner on the compose screen. */
  @RequirePermission('mail:send')
  @Get('status')
  status() {
    return { provider: this.mail.provider, from: this.mail.from, live: this.mail.provider !== 'console' };
  }

  /** How many active accounts in each group have an email address. */
  @RequirePermission('mail:send')
  @Get('audience')
  async audience() {
    const rows = await this.prisma.user.groupBy({ by: ['role'], where: { isActive: true, email: { not: null } }, _count: true });
    return Object.fromEntries(ROLES.map((r) => [r, rows.find((x) => x.role === r)?._count ?? 0]));
  }

  /** People with an email address, by name, phone or email, for picking recipients. */
  @RequirePermission('mail:send')
  @Get('people')
  people(@Query('q') q?: string) {
    const term = q?.trim();
    return this.prisma.user.findMany({
      where: {
        isActive: true,
        email: { not: null },
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { phone: { contains: term.replace(/\s/g, '') } }, { email: { contains: term.toLowerCase() } }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, name: true, email: true, phone: true, role: true },
    });
  }

  @RequirePermission('mail:send')
  @Get()
  async history(@Query('before') before?: string) {
    const rows = await this.prisma.emailMessage.findMany({
      where: before ? { createdAt: { lt: new Date(before) } } : {},
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, subject: true, audience: true, status: true, total: true, sent: true, failed: true, createdAt: true, finishedAt: true, sender: { select: { name: true } } },
    });
    return { items: rows, next: rows.length === 30 ? rows[rows.length - 1]!.createdAt.toISOString() : null };
  }

  @RequirePermission('mail:send')
  @Get(':id')
  async message(@Param('id') id: string) {
    const msg = await this.prisma.emailMessage.findUnique({
      where: { id },
      include: {
        sender: { select: { name: true } },
        // Failures first, so the admin sees what needs attention.
        recipients: { orderBy: [{ status: 'asc' }, { createdAt: 'asc' }], take: 500, select: { id: true, email: true, name: true, status: true, error: true, sentAt: true, userId: true } },
      },
    });
    if (!msg) throw notFound('Email not found');
    return msg;
  }

  @RequirePermission('mail:send')
  @Post()
  async send(@Body(new ZodPipe(sendSchema)) body: SendBody, @CurrentUser() user: AuthUser) {
    const { list, audience } = await this.recipients(body.to);
    if (!list.length) throw badRequest('NO_RECIPIENTS', body.to.kind === 'role' ? 'Nobody in that group has an email address yet.' : 'None of those people have an email address.');
    if (list.length > MAX_RECIPIENTS) throw badRequest('TOO_MANY_RECIPIENTS', `That is ${list.length} people; one email can go to at most ${MAX_RECIPIENTS}.`);

    const msg = await this.prisma.$transaction(async (tx) => {
      const m = await tx.emailMessage.create({ data: { senderId: user.id, subject: body.subject, body: body.body, audience, total: list.length } });
      await tx.emailRecipient.createMany({ data: list.map((r) => ({ messageId: m.id, userId: r.userId, email: r.email, name: r.name })) });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'mail.send', entity: 'EmailMessage', entityId: m.id, data: { subject: body.subject, audience, total: list.length } } });
      return m;
    });
    return { id: msg.id, total: list.length, audience };
  }

  /** Puts the failed recipients of a message back in the queue. */
  @RequirePermission('mail:send')
  @Post(':id/retry')
  async retry(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const { count } = await this.prisma.emailRecipient.updateMany({ where: { messageId: id, status: 'FAILED' }, data: { status: 'PENDING', attempts: 0, error: null } });
    if (count) {
      await this.prisma.emailMessage.update({ where: { id }, data: { status: 'SENDING', finishedAt: null } });
      await this.prisma.auditLog.create({ data: { actorId: user.id, action: 'mail.retry', entity: 'EmailMessage', entityId: id, data: { count } } });
    }
    return { requeued: count };
  }

  private async recipients(to: SendBody['to']) {
    const select = { id: true, name: true, email: true } as const;
    let users: { id: string; name: string; email: string | null }[];
    let extra: string[] = [];
    let audience: string;
    if (to.kind === 'role') {
      users = await this.prisma.user.findMany({ where: { role: to.role, isActive: true, email: { not: null } }, select });
      audience = GROUP[to.role];
    } else if (to.kind === 'users') {
      users = await this.prisma.user.findMany({ where: { id: { in: to.ids }, isActive: true, email: { not: null } }, select });
      audience = users.length === 1 ? (users[0]!.name || users[0]!.email!) : `${users.length} people`;
    } else {
      const emails = [...new Set(to.emails.map((e) => e.trim().toLowerCase()))];
      // Known addresses keep their account (and name); the rest are sent as typed.
      users = await this.prisma.user.findMany({ where: { email: { in: emails } }, select });
      const known = new Set(users.map((u) => u.email!.toLowerCase()));
      extra = emails.filter((e) => !known.has(e));
      audience = emails.length === 1 ? emails[0]! : `${emails.length} addresses`;
    }
    const seen = new Set<string>();
    const list: { userId: string | null; email: string; name: string }[] = [];
    for (const u of users) {
      const email = u.email!.trim().toLowerCase();
      if (seen.has(email)) continue;
      seen.add(email);
      list.push({ userId: u.id, email, name: u.name });
    }
    for (const email of extra) if (!seen.has(email)) list.push({ userId: null, email, name: '' });
    return { list, audience };
  }
}

@Module({ controllers: [MailController], providers: [MailService, MailOutbox], exports: [MailOutbox] })
export class MailModule {}
