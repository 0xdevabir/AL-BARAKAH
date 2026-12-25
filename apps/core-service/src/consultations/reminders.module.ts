import { Body, Controller, Get, Inject, Injectable, Module, Param, Post, Put } from '@nestjs/common';
import { doseTakenSchema, medicinePlanSchema } from '@albarakah/contracts';
import type { MedicinePlan, PrismaClient } from '@albarakah/database';
import { DEFAULT_DOSE_TIMES, dhakaDayStart, dhakaHour, type DosePart, dosesEnd, dosesOn, type DoseTimes } from '@albarakah/domain';
import { type AuthUser, badRequest, CurrentUser, notFound, PRISMA, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import type { z } from 'zod';
import { notify } from '../notifications/notify.js';
import { PushModule, WebPush } from '../notifications/push.js';
import { readRx } from './rx.js';

const MIN = 60_000;
const DAY = 86_400_000;
/** A dose reminder that could not go out within this long is dropped: a late one invites a double dose. */
const LATE_MINUTES = 15;
const PART_NAME: Record<DosePart, string> = { MORNING: 'morning', NOON: 'noon', EVENING: 'evening', NIGHT: 'night' };
const timesOf = (p: MedicinePlan): DoseTimes => ({ MORNING: p.morning, NOON: p.noon, EVENING: p.evening, NIGHT: p.night });

/** Medicine times and follow-ups. Reminders say that something is due, never which medicine: phones show them on a locked screen. */
@Injectable()
export class RemindersService {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, private readonly push: WebPush) {}

  /** The patient's own finished prescription. A medical centre's shared account has no single person to remind. */
  private async rxFor(userId: string, id: string) {
    const c = await this.prisma.consultation.findFirst({
      where: { id, customerId: userId, status: 'COMPLETED', organizationId: null },
      select: { prescription: true, prescribedAt: true, updatedAt: true, medicinePlan: true },
    });
    const rx = readRx(c?.prescription);
    if (!c || !rx) throw notFound('No prescription on this consultation');
    const writtenAt = c.prescribedAt ?? c.updatedAt;
    return { items: rx.items, writtenAt, endsAt: dosesEnd(rx.items, writtenAt), plan: c.medicinePlan };
  }

  async view(userId: string, id: string) {
    const { writtenAt, endsAt, plan } = await this.rxFor(userId, id);
    return { writtenAt, endsAt, remind: plan?.remind ?? false, times: plan ? timesOf(plan) : DEFAULT_DOSE_TIMES, taken: plan?.taken ?? [] };
  }

  async save(userId: string, id: string, body: z.output<typeof medicinePlanSchema>, now = new Date()) {
    const { endsAt } = await this.rxFor(userId, id);
    if (!endsAt) throw badRequest('NO_DOSE_TIMES', 'Nothing on this prescription has a set time');
    const { MORNING: morning, NOON: noon, EVENING: evening, NIGHT: night } = body.times;
    // Counting from now means switching on just after a dose time does not send that one late.
    const data = { remind: body.remind, morning, noon, evening, night, endsAt, lastSentAt: now };
    await this.prisma.medicinePlan.upsert({ where: { consultationId: id }, create: { consultationId: id, userId, ...data }, update: data });
    return this.view(userId, id);
  }

  async mark(userId: string, id: string, { key, taken }: z.output<typeof doseTakenSchema>) {
    const { items, writtenAt, endsAt, plan } = await this.rxFor(userId, id);
    const slot = dosesOn(items, writtenAt, new Date(`${key.slice(0, 10)}T06:00:00Z`), plan ? timesOf(plan) : DEFAULT_DOSE_TIMES).find((s) => s.key === key);
    if (!endsAt || !slot) throw badRequest('NOT_A_DOSE', 'There is no dose at that time');
    await this.prisma.medicinePlan.upsert({ where: { consultationId: id }, create: { consultationId: id, userId, endsAt }, update: {} });
    // One statement, so two quick taps cannot lose each other's tick.
    if (taken) await this.prisma.$executeRaw`UPDATE "MedicinePlan" SET "taken" = array_append(array_remove("taken", ${key}), ${key}), "updatedAt" = now() WHERE "consultationId" = ${id}`;
    else await this.prisma.$executeRaw`UPDATE "MedicinePlan" SET "taken" = array_remove("taken", ${key}), "updatedAt" = now() WHERE "consultationId" = ${id}`;
    return this.view(userId, id);
  }

  async tick(now = new Date()) {
    await this.doses(now);
    await this.followUps(now);
  }

  private async doses(now: Date) {
    const minute = Math.floor((now.getTime() - dhakaDayStart(now)) / MIN);
    const due = { gt: minute - LATE_MINUTES, lte: minute };
    let cursor: string | undefined;
    for (;;) {
      const plans = await this.prisma.medicinePlan.findMany({
        where: { remind: true, endsAt: { gte: new Date(now.getTime() - LATE_MINUTES * MIN) }, OR: [{ morning: due }, { noon: due }, { evening: due }, { night: due }] },
        include: { consultation: { select: { prescription: true, prescribedAt: true, updatedAt: true } } },
        orderBy: { consultationId: 'asc' }, take: 200,
        ...(cursor ? { cursor: { consultationId: cursor }, skip: 1 } : {}),
      });
      for (const p of plans) {
        const rx = readRx(p.consultation.prescription);
        if (!rx) continue;
        const slot = dosesOn(rx.items, p.consultation.prescribedAt ?? p.consultation.updatedAt, now, timesOf(p))
          .find((s) => s.at <= now && now.getTime() - s.at.getTime() < LATE_MINUTES * MIN);
        if (!slot || p.taken.includes(slot.key)) continue;
        // The guarded update is what lets several workers run without sending twice.
        const mine = await this.prisma.medicinePlan.updateMany({
          where: { consultationId: p.consultationId, remind: true, OR: [{ lastSentAt: null }, { lastSentAt: { lt: slot.at } }] }, data: { lastSentAt: now },
        });
        if (mine.count) {
          await this.tell(p.userId, 'medicine.due', `Time for your ${PART_NAME[slot.part]} medicines`, 'Open to see what to take, and tick it off.', `/doctors/bookings/${p.consultationId}?plan=1`, `dose-${p.consultationId}`);
        }
      }
      if (plans.length < 200) return;
      cursor = plans.at(-1)!.consultationId;
    }
  }

  /** The day before a follow-up, or that morning for one asked for the very next day. Quiet at night, and silent once it is booked. */
  private async followUps(now: Date) {
    const hour = dhakaHour(now);
    if (hour < 9 || hour >= 21) return;
    const due = await this.prisma.consultation.findMany({
      where: {
        status: 'COMPLETED', organizationId: null, followUpRemindedAt: null,
        followUpAt: { gt: now, lt: new Date(dhakaDayStart(now) + 2 * DAY) }, prescribedAt: { lt: new Date(now.getTime() - 12 * 60 * MIN) },
      },
      take: 200,
      select: {
        id: true, customerId: true, doctorId: true, followUpAt: true, prescribedAt: true,
        doctor: { select: { user: { select: { name: true } } } },
        meetings: { where: { status: { in: ['SCHEDULED', 'LIVE'] } }, select: { id: true } },
      },
    });
    for (const c of due) {
      const mine = await this.prisma.consultation.updateMany({ where: { id: c.id, followUpRemindedAt: null }, data: { followUpRemindedAt: now } });
      if (!mine.count || !c.doctorId) continue;
      const booked = c.meetings.length || await this.prisma.consultation.count({
        where: { customerId: c.customerId, doctorId: c.doctorId, createdAt: { gt: c.prescribedAt! }, status: { in: ['HOLD', 'CONFIRMED', 'COMPLETED'] } },
      });
      if (booked) continue;
      const today = c.followUpAt!.getTime() < dhakaDayStart(now) + DAY;
      await this.tell(
        c.customerId, 'followup.due', `Your follow-up is due ${today ? 'today' : 'tomorrow'}`,
        `${c.doctor?.user.name ?? 'Your doctor'} asked to see you again. Choose a time that suits you.`, `/doctors/${c.doctorId}`, `followup-${c.id}`, true,
      );
    }
  }

  /** On the phone when notifications are on; otherwise in the inbox, which also keeps anything worth finding later. */
  private async tell(userId: string, kind: string, title: string, body: string, link: string, tag: string, keep = false) {
    const reached = await this.push.send([userId], { title, body, link, tag }, 60 * LATE_MINUTES);
    if (keep || !reached) await notify(this.prisma, [{ userId, kind, title, body, link }]);
  }
}

@Controller('consultations/:id/plan')
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @RequirePermission('consultation:book')
  @Get()
  view(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.reminders.view(u.id, id);
  }

  @RequirePermission('consultation:book')
  @Put()
  save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(medicinePlanSchema)) body: z.output<typeof medicinePlanSchema>) {
    return this.reminders.save(u.id, id, body);
  }

  @RequirePermission('consultation:book')
  @Post('taken')
  mark(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(doseTakenSchema)) body: z.output<typeof doseTakenSchema>) {
    return this.reminders.mark(u.id, id, body);
  }
}

@Module({ imports: [PushModule], controllers: [RemindersController], providers: [RemindersService], exports: [RemindersService] })
export class RemindersModule {}
