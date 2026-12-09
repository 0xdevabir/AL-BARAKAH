import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { chatMessageSchema, chatUploadSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { type AuthUser, badRequest, conflict, CurrentUser, notFound, PRISMA, REDIS, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import { Alerts } from '../notifications/alerts.js';
import { StorageService } from '../storage/storage.module.js';

/** Live updates for one open chat window: new messages, read receipts and typing. */
export const chatChannel = (consultationId: string) => `chat:${consultationId}`;
/** After a visit the patient can still ask questions for at least this long, or until the follow-up date. */
const AFTER_VISIT_DAYS = 7;
/** At most one inbox row per conversation in this window; the badge and live push cover the rest. */
const NOTIFY_QUIET_MS = 15 * 60_000;
const HISTORY = 200;

type Side = 'patient' | 'doctor' | 'desk';

/**
 * Secure messaging between a patient and their doctor about one consultation, with photos and PDFs.
 * Open while the visit is booked and for a week after it (longer if the doctor asked for a follow-up).
 */
@Controller('chat')
export class ChatController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly storage: StorageService,
    private readonly alerts: Alerts,
  ) {}

  /** Who the user is in this conversation, or 404: the patient, the doctor, or the kiosk desk that booked it. */
  private async side(userId: string, consultationId: string) {
    const c = await this.prisma.consultation.findUnique({
      where: { id: consultationId },
      select: {
        id: true, code: true, status: true, customerId: true, organizationId: true, prescription: true, prescribedAt: true, updatedAt: true, patientName: true,
        customer: { select: { name: true } },
        doctor: { select: { userId: true, specialty: true, photoUrl: true, user: { select: { name: true } } } },
      },
    });
    if (!c || !c.doctor) throw notFound('Conversation not found');
    let side: Side | null = null;
    if (c.doctor.userId === userId) side = 'doctor';
    else if (c.customerId === userId) side = c.organizationId ? 'desk' : 'patient';
    else if (c.organizationId) {
      // Any desk at the same centre can follow up on its students' visits.
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { kioskOrgId: true } });
      if (u?.kioskOrgId === c.organizationId) side = 'desk';
    }
    if (!side) throw notFound('Conversation not found');
    const followUp = Number((c.prescription as { followUpDays?: number } | null)?.followUpDays ?? 0);
    const closedAt = (c.prescribedAt ?? c.updatedAt).getTime() + Math.max(AFTER_VISIT_DAYS, followUp + 2) * 86_400_000;
    const open = c.status === 'CONFIRMED' || (c.status === 'COMPLETED' && Date.now() < closedAt);
    return { c, side, open, closesAt: c.status === 'COMPLETED' ? new Date(closedAt) : null, doctorUserId: c.doctor.userId };
  }

  /** The other side's user ids: the doctor, or the account that booked (the patient or the kiosk desk). */
  private peers(s: Awaited<ReturnType<ChatController['side']>>) {
    return s.side === 'doctor' ? [s.c.customerId] : [s.doctorUserId];
  }

  /** Unread messages across all the user's conversations, for the badge. */
  @RequirePermission('self:read')
  @Get('unread')
  async unread(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.consultationMessage.groupBy({
      by: ['consultationId'],
      where: { readAt: null, senderId: { not: u.id }, consultation: { OR: [{ customerId: u.id }, { doctor: { userId: u.id } }] } },
      _count: { _all: true },
    });
    return { total: rows.reduce((n, r) => n + r._count._all, 0), byConsultation: Object.fromEntries(rows.map((r) => [r.consultationId, r._count._all])) };
  }

  @RequirePermission('self:read')
  @Get(':id')
  async thread(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const s = await this.side(u.id, id);
    const rows = await this.prisma.consultationMessage.findMany({
      where: { consultationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: HISTORY,
      select: { id: true, senderId: true, body: true, fileKey: true, fileName: true, contentType: true, readAt: true, createdAt: true, sender: { select: { name: true, role: true } } },
    });
    // Opening the thread reads it; the sender sees the ticks turn blue.
    const unseen = rows.filter((r) => r.senderId !== u.id && !r.readAt).map((r) => r.id);
    if (unseen.length) {
      await this.prisma.consultationMessage.updateMany({ where: { id: { in: unseen } }, data: { readAt: new Date() } });
      await this.redis.publish(chatChannel(id), JSON.stringify({ type: 'read', by: u.id })).catch(() => 0);
      await this.prisma.notification.updateMany({ where: { userId: u.id, kind: 'chat.message', readAt: null, link: { contains: id } }, data: { readAt: new Date() } });
    }
    const messages = await Promise.all(rows.reverse().map(async (r) => ({
      id: r.id, mine: r.senderId === u.id, from: r.sender.role === 'DOCTOR' ? 'doctor' : 'patient', senderName: r.sender.name,
      body: r.body, createdAt: r.createdAt, readAt: unseen.includes(r.id) ? new Date() : r.readAt,
      file: r.fileKey ? { name: r.fileName ?? 'File', contentType: r.contentType ?? '', url: await this.storage.signedReadUrl(r.fileKey) } : null,
    })));
    const peer = s.side === 'doctor'
      ? { name: s.c.patientName || s.c.customer.name || 'Patient', role: 'patient' as const, specialty: null, photoUrl: null }
      : { name: s.c.doctor!.user.name, role: 'doctor' as const, specialty: s.c.doctor!.specialty, photoUrl: s.c.doctor!.photoUrl || null };
    return { consultationId: id, code: s.c.code, side: s.side, open: s.open, closesAt: s.closesAt, peer, messages };
  }

  @RequirePermission('self:read')
  @Post(':id/upload-url')
  async uploadUrl(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(chatUploadSchema)) body: z.output<typeof chatUploadSchema>) {
    const s = await this.side(u.id, id);
    if (!s.open) throw conflict('CHAT_CLOSED', 'This conversation has closed. Book a follow-up to ask more.');
    return this.storage.consultationFileUploadUrl(id, body.contentType);
  }

  @RequirePermission('self:read')
  @Post(':id/messages')
  async send(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(chatMessageSchema)) body: z.output<typeof chatMessageSchema>) {
    const s = await this.side(u.id, id);
    if (!s.open) throw conflict('CHAT_CLOSED', 'This conversation has closed. Book a follow-up to ask more.');
    // Only keys minted for this consultation, so nobody can attach another patient's file.
    if (body.file && (!body.file.key.startsWith(`consult/${id}/`) || body.file.key.includes('..'))) throw badRequest('INVALID_FILE', 'Upload the file again');
    const m = await this.prisma.consultationMessage.create({
      data: { consultationId: id, senderId: u.id, body: body.body, fileKey: body.file?.key, fileName: body.file?.name, contentType: body.file?.contentType },
      select: { id: true, createdAt: true },
    });
    await this.redis.publish(chatChannel(id), JSON.stringify({ type: 'message', id: m.id, by: u.id })).catch(() => 0);
    const me = s.side === 'doctor' ? s.c.doctor!.user.name : s.c.patientName || s.c.customer.name || 'Patient';
    const preview = body.body ? body.body.slice(0, 120) : `📎 ${body.file!.name}`;
    for (const peer of this.peers(s)) {
      const link = peer === s.doctorUserId ? `/doctor/bookings?id=${id}&chat=1` : s.c.organizationId ? `/session/${id}` : `/doctors/bookings/${id}?chat=1`;
      const recent = await this.prisma.notification.count({ where: { userId: peer, kind: 'chat.message', link, readAt: null, createdAt: { gt: new Date(Date.now() - NOTIFY_QUIET_MS) } } });
      const event = { type: 'chat.message' as const, consultationId: id, from: me, preview };
      if (recent) await this.alerts.push(peer, event);
      else await this.alerts.send([{ userId: peer, kind: 'chat.message', title: `New message from ${me}`, body: preview, link, event }]);
    }
    return { id: m.id, createdAt: m.createdAt };
  }

  /** "Typing…" in the other window; nothing is stored. */
  @RequirePermission('self:read')
  @Post(':id/typing')
  async typing(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.side(u.id, id);
    await this.redis.publish(chatChannel(id), JSON.stringify({ type: 'typing', by: u.id })).catch(() => 0);
    return { ok: true };
  }

  @RequirePermission('self:read')
  @Post(':id/ticket')
  async ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.side(u.id, id);
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(`sse:${ticket}`, chatChannel(id), 'EX', 60);
    return { ticket };
  }
}
