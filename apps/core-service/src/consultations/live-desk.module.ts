import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import { triageSchema } from '@albarakah/contracts';
import type { Prisma, PrismaClient } from '@albarakah/database';
import { careArea, dhakaMonthKey, dhakaMonthRange, doctorSharePoisha, doctorSuits, triageSummary } from '@albarakah/domain';
import { conflict, notFound, PRISMA, REDIS } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import { activeAdminIds, notify } from '../notifications/notify.js';
import { PushModule, WebPush } from '../notifications/push.js';
import { SettingsModule, SettingsService } from '../settings/settings.module.js';
import { PartnerBilling } from './partner-billing.js';

/** Every live doctor's portal listens here; messages only say what changed, the portal refetches. */
export const DOCTORS_LIVE_CHANNEL = 'doctors:live';
/** An instant call is booked for this long once a doctor picks it up. */
export const INSTANT_MINUTES = 20;
/** A doctor's "live" flag lapses on its own if they close the portal, like a rider's online flag. */
export const DUTY_TTL = 30 * 60;
export const doctorDutyKey = (doctorId: string) => `doctor:duty:${doctorId}`;


export type LiveEvent =
  | { type: 'request.new'; id: string; area: string | null; widened: boolean }
  | { type: 'request.gone'; id: string; reason: 'claimed' | 'cancelled' | 'expired' };

type LiveDoctor = { id: string; userId: string; specialty: string; tier: string };

/** Unclaimed instant requests: paid (or a kiosk's), not yet picked up by anyone. */
const OPEN_REQUEST = { kind: 'INSTANT', status: 'CONFIRMED', doctorId: null } satisfies Prisma.ConsultationWhereInput;

/**
 * The live desk for "see a doctor now". A request is broadcast to every live doctor who suits the triage,
 * the first to pick it up gets it, and requests nobody takes are widened to all live doctors, then expired.
 */
@Injectable()
export class LiveDesk {
  private readonly log = new Logger('LiveDesk');

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly settings: SettingsService,
    private readonly push: WebPush,
  ) {}

  /** Doctors with the portal open and "live" switched on. Any tier can go live. */
  async liveDoctors(): Promise<LiveDoctor[]> {
    const doctors = await this.prisma.doctor.findMany({
      where: { isActive: true, onboardedAt: { not: null }, user: { isActive: true } },
      select: { id: true, userId: true, specialty: true, tier: true },
    });
    if (!doctors.length) return [];
    const flags = await this.redis.mget(...doctors.map((d) => doctorDutyKey(d.id))).catch(() => doctors.map(() => null));
    return doctors.filter((_, i) => !!flags[i]);
  }

  async isLive(doctorId: string) {
    return !!(await this.redis.get(doctorDutyKey(doctorId)).catch(() => null));
  }

  publish(event: LiveEvent) {
    return this.redis.publish(DOCTORS_LIVE_CHANNEL, JSON.stringify(event)).catch(() => 0);
  }

  /** Whether a doctor may see and pick up a request: it suits them, or nobody suitable took it in time. */
  visibleTo(d: { specialty: string; tier: string }, r: { specialty: string | null; widenedAt: Date | null }) {
    return !!r.widenedAt || doctorSuits(d, r.specialty);
  }

  /**
   * Alerts every suitable live doctor about a request that is ready to be picked up. With nobody suitable
   * live, it goes to every live doctor straight away; with nobody live at all, admins are told.
   */
  async broadcast(consultationId: string) {
    const c = await this.prisma.consultation.findFirst({
      where: { id: consultationId, ...OPEN_REQUEST },
      select: { id: true, code: true, specialty: true, widenedAt: true, triage: true, reason: true, organization: { select: { name: true } } },
    });
    if (!c) return { notified: 0 };
    const live = await this.liveDoctors();
    let targets = live.filter((d) => this.visibleTo(d, c));
    let widened = !!c.widenedAt;
    if (!targets.length && live.length) {
      await this.prisma.consultation.updateMany({ where: { id: c.id, widenedAt: null }, data: { widenedAt: new Date() } });
      targets = live;
      widened = true;
    }
    const area = careArea(c.specialty);
    const t = triageSchema.safeParse(c.triage);
    const title = `Patient waiting: ${area.label}${c.organization ? ` at ${c.organization.name}` : ''}`;
    const link = `/doctor?request=${c.id}`;
    await notify(this.prisma, targets.map((d) => ({
      userId: d.userId, kind: 'consult.request', title, body: t.success ? triageSummary(t.data) : (c.reason ?? ''), link,
    })));
    await this.publish({ type: 'request.new', id: c.id, area: c.specialty, widened });
    // Rings the phones and computers of suitable doctors, portal open or not. What the patient said stays out of it:
    // it shows on a lock screen. Not awaited, so a slow push service never keeps the patient waiting.
    void this.pushTargets(c, targets).then((ids) => this.push.send(ids, { title, body: 'Tap to pick up this patient', link, tag: `request-${c.id}` })).catch((err) => this.log.warn(`Push failed: ${err}`));
    if (!live.length) {
      const admins = await activeAdminIds(this.prisma);
      await notify(this.prisma, admins.map((a) => ({
        userId: a.id, kind: 'consult.no_doctor', title: `No doctor live for ${c.code}`,
        body: `A patient is waiting for ${area.label.toLowerCase()} and no doctor is live.`, link: `/admin/consultations?id=${c.id}`,
      })));
    }
    return { notified: targets.length };
  }

  /** Open requests a doctor can pick up now, oldest first, with the triage a doctor needs to decide. */
  async openFor(d: { specialty: string; tier: string }) {
    const rows = await this.prisma.consultation.findMany({
      where: OPEN_REQUEST,
      orderBy: { startsAt: 'asc' },
      take: 100,
      select: {
        id: true, code: true, startsAt: true, specialty: true, triage: true, reason: true, widenedAt: true,
        patientName: true, organization: { select: { name: true, code: true } }, customer: { select: { name: true } },
      },
    });
    const s = await this.settings.get();
    const now = Date.now();
    return rows.filter((r) => this.visibleTo(d, r)).map(({ startsAt, customer, ...r }) => ({
      ...r,
      waitingSince: startsAt,
      patient: r.patientName || customer.name || 'Patient',
      areaLabel: careArea(r.specialty).label,
      suits: doctorSuits(d, r.specialty),
      overdue: now - startsAt.getTime() > s.instantResponseMinutes * 60_000,
    }));
  }

  /**
   * First doctor to pick up a request gets it. The guarded update is the lock: a second doctor tapping at the
   * same moment changes nothing and is told it has gone. They then talk on our own audio call.
   */
  async claim(doctor: { id: string; userId: string; specialty: string; tier: string; user: { name: string } }, id: string) {
    const r = await this.prisma.consultation.findFirst({ where: { id, ...OPEN_REQUEST }, select: { id: true, specialty: true, widenedAt: true, customerId: true, organizationId: true, rejectedBy: true } });
    if (!r) throw conflict('REQUEST_GONE', 'Another doctor already picked this patient up');
    if (!this.visibleTo(doctor, r)) throw conflict('NOT_YOUR_AREA', 'This patient needs a different kind of doctor');
    if (r.rejectedBy.includes(doctor.id)) throw conflict('DECLINED', 'You passed on this patient earlier');
    const now = new Date();
    const busy = await this.prisma.consultation.count({
      where: { doctorId: doctor.id, kind: 'INSTANT', status: 'CONFIRMED', acceptedAt: { not: null }, endsAt: { gt: now } },
    });
    if (busy) throw conflict('IN_A_CALL', 'Finish or close your current call before picking up the next patient');
    const taken = await this.prisma.consultation.updateMany({
      where: { id, ...OPEN_REQUEST },
      data: {
        doctorId: doctor.id, acceptedAt: now, startsAt: now, endsAt: new Date(now.getTime() + INSTANT_MINUTES * 60_000),
        channel: 'IN_APP',
      },
    });
    if (taken.count === 0) throw conflict('REQUEST_GONE', 'Another doctor already picked this patient up');
    await this.publish({ type: 'request.gone', id, reason: 'claimed' });
    await notify(this.prisma, [{
      userId: r.customerId, kind: 'consultation.accepted', link: r.organizationId ? `/session/${id}` : `/doctors/bookings/${id}`,
      title: `${doctor.user.name} is ready for you`, body: 'Keep the visit open: the doctor will call you there.',
    }]);
    return { ok: true, id };
  }

  /** Doctors who turned device alerts on: a patient reaches them with the portal closed. */
  reachableDoctors(): Promise<LiveDoctor[]> {
    return this.prisma.doctor.findMany({
      where: { isActive: true, onboardedAt: { not: null }, user: { isActive: true, pushSubscriptions: { some: {} } } },
      select: { id: true, userId: true, specialty: true, tier: true },
    });
  }

  /** Everyone alerted live, plus suitable doctors who can be reached on their own devices. */
  private async pushTargets(r: { specialty: string | null; widenedAt: Date | null }, live: LiveDoctor[]) {
    const reachable = await this.reachableDoctors();
    return [...new Set([...live, ...reachable.filter((d) => this.visibleTo(d, r))].map((d) => d.userId))];
  }

  /** A doctor who picked up a call but cannot go ahead puts it back on the board for someone else. */
  async release(doctorId: string, id: string, actorId: string, reason?: string) {
    const now = new Date();
    const r = await this.prisma.consultation.updateMany({
      where: { id, doctorId, kind: 'INSTANT', status: 'CONFIRMED', prescribedAt: null },
      data: { doctorId: null, acceptedAt: null, rejectedBy: { push: doctorId }, startsAt: now, endsAt: new Date(now.getTime() + INSTANT_MINUTES * 60_000), channel: 'IN_APP' },
    });
    if (r.count === 0) throw notFound('This call is not yours to hand back');
    await this.prisma.auditLog.create({ data: { actorId, action: 'consultation.release', entity: 'Consultation', entityId: id, data: { reason } } });
    await this.broadcast(id);
    return { ok: true };
  }

  /** Worker: requests nobody suitable took within half the promised time are opened to every live doctor. */
  async widenStale() {
    const s = await this.settings.get();
    const cutoff = new Date(Date.now() - Math.max(1, s.instantResponseMinutes / 2) * 60_000);
    const stale = await this.prisma.consultation.findMany({ where: { ...OPEN_REQUEST, widenedAt: null, startsAt: { lt: cutoff } }, select: { id: true } });
    for (const { id } of stale) {
      const r = await this.prisma.consultation.updateMany({ where: { id, ...OPEN_REQUEST, widenedAt: null }, data: { widenedAt: new Date() } });
      if (r.count) await this.broadcast(id);
    }
    return stale.length;
  }

  /**
   * Worker: a request still waiting after three times the promised response is called off so the patient is
   * not left on hold. Paid ones are returned for refund; kiosk ones cost nothing.
   */
  async expireUnclaimed() {
    const s = await this.settings.get();
    const cutoff = new Date(Date.now() - s.instantResponseMinutes * 3 * 60_000);
    const old = await this.prisma.consultation.findMany({
      where: { ...OPEN_REQUEST, startsAt: { lt: cutoff } },
      select: { id: true, code: true, customerId: true, payments: { where: { status: 'PAID' }, select: { id: true } } },
    });
    const refunds: string[] = [];
    for (const c of old) {
      const r = await this.prisma.consultation.updateMany({
        where: { id: c.id, ...OPEN_REQUEST },
        data: { status: 'CANCELLED', cancelledBy: 'SYSTEM', cancelReason: 'No doctor was free to pick up the call' },
      });
      if (!r.count) continue;
      await this.publish({ type: 'request.gone', id: c.id, reason: 'expired' });
      if (c.payments[0]) refunds.push(c.payments[0].id);
      await notify(this.prisma, [{
        userId: c.customerId, kind: 'consultation.expired', link: `/doctors/bookings/${c.id}`,
        title: 'Sorry, no doctor was free', body: c.payments[0] ? 'Your payment is being refunded to your bKash.' : 'Please try again in a little while.',
      }]);
    }
    if (old.length) this.log.warn(`Expired ${old.length} unclaimed instant request(s)`);
    return refunds;
  }
}

/**
 * What the platform owes each doctor. A completed session credits the doctor's share once; a month's unpaid
 * credits are gathered into a payout, and marking it paid debits the same amount, so the balance always nets.
 */
@Injectable()
export class DoctorLedger {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly settings: SettingsService,
  ) {}

  /** Credits a completed session; safe to call twice, the unique (consultation, type) keeps one row. */
  async credit(consultationId: string) {
    const c = await this.prisma.consultation.findFirst({
      where: { id: consultationId, status: 'COMPLETED', doctorId: { not: null } },
      select: { id: true, code: true, doctorId: true, feePoisha: true },
    });
    if (!c?.doctorId) return null;
    const s = await this.settings.get();
    const amount = doctorSharePoisha(c.feePoisha, s.doctorCommissionPct);
    if (amount <= 0) return null;
    await this.prisma.doctorLedgerEntry.createMany({
      data: [{ doctorId: c.doctorId, type: 'EARNING', amountPoisha: amount, consultationId: c.id, note: `Session ${c.code}` }],
      skipDuplicates: true,
    });
    return amount;
  }

  /** Completed sessions that somehow missed their credit (a crash between steps) get it now. */
  async backfill(since = new Date(Date.now() - 120 * 86_400_000)) {
    const missing = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id FROM "Consultation" c
      WHERE c.status = 'COMPLETED' AND c."doctorId" IS NOT NULL AND c."startsAt" >= ${since}
        AND NOT EXISTS (SELECT 1 FROM "DoctorLedgerEntry" e WHERE e."consultationId" = c.id AND e.type = 'EARNING')
      LIMIT 500`;
    for (const m of missing) await this.credit(m.id);
    return missing.length;
  }

  /**
   * Gathers every unpaid credit up to the end of `month` into one payout per doctor. A payout already drafted
   * for that month picks up late credits; one already paid is left alone and late credits wait for next month.
   */
  async draftPayouts(month: string) {
    const { end } = dhakaMonthRange(month);
    const owed = await this.prisma.doctorLedgerEntry.groupBy({
      by: ['doctorId'],
      where: { payoutId: null, type: { in: ['EARNING', 'ADJUSTMENT'] }, createdAt: { lt: end } },
      _sum: { amountPoisha: true },
    });
    let drafted = 0;
    for (const o of owed) {
      if ((o._sum.amountPoisha ?? 0) <= 0) continue;
      await this.prisma.$transaction(async (tx) => {
        const existing = await tx.doctorPayout.findUnique({ where: { doctorId_month: { doctorId: o.doctorId, month } } });
        if (existing?.status === 'PAID') return;
        const payout = existing ?? (await tx.doctorPayout.create({ data: { doctorId: o.doctorId, month, amountPoisha: 0, sessions: 0 } }));
        await tx.doctorLedgerEntry.updateMany({
          where: { doctorId: o.doctorId, payoutId: null, type: { in: ['EARNING', 'ADJUSTMENT'] }, createdAt: { lt: end } },
          data: { payoutId: payout.id },
        });
        const [sum, sessions] = await Promise.all([
          tx.doctorLedgerEntry.aggregate({ where: { payoutId: payout.id, type: { in: ['EARNING', 'ADJUSTMENT'] } }, _sum: { amountPoisha: true } }),
          tx.doctorLedgerEntry.count({ where: { payoutId: payout.id, type: 'EARNING' } }),
        ]);
        await tx.doctorPayout.update({ where: { id: payout.id }, data: { amountPoisha: Math.max(0, sum._sum.amountPoisha ?? 0), sessions } });
        drafted++;
      });
    }
    return drafted;
  }

  async markPaid(payoutId: string, actorId: string, method: string, reference: string) {
    const p = await this.prisma.doctorPayout.findUnique({ where: { id: payoutId }, include: { doctor: { select: { userId: true } } } });
    if (!p) throw notFound('Payout not found');
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.doctorPayout.updateMany({
        where: { id: payoutId, status: 'PENDING' },
        data: { status: 'PAID', paidAt: now, paidById: actorId, method, reference: reference || null },
      });
      if (r.count === 0) throw conflict('ALREADY_PAID', 'This payout is already marked paid');
      await tx.doctorLedgerEntry.create({
        data: { doctorId: p.doctorId, type: 'PAYOUT', amountPoisha: -p.amountPoisha, payoutId, note: `Payout ${p.month} via ${method}${reference ? ` (${reference})` : ''}` },
      });
      await tx.auditLog.create({ data: { actorId, action: 'doctor.payout', entity: 'DoctorPayout', entityId: payoutId, data: { amountPoisha: p.amountPoisha, method, reference } } });
    });
    await notify(this.prisma, [{
      userId: p.doctor.userId, kind: 'doctor.payout', link: '/doctor/earnings',
      title: `Payout for ${p.month} sent`, body: `${(p.amountPoisha / 100).toLocaleString('en-US')} Tk via ${method}.`,
    }]);
    return { ok: true };
  }

  async adjust(doctorId: string, actorId: string, amountPoisha: number, note: string) {
    const d = await this.prisma.doctor.findUnique({ where: { id: doctorId }, select: { id: true } });
    if (!d) throw notFound('Doctor not found');
    const e = await this.prisma.doctorLedgerEntry.create({ data: { doctorId, type: 'ADJUSTMENT', amountPoisha, note } });
    await this.prisma.auditLog.create({ data: { actorId, action: 'doctor.ledger.adjust', entity: 'Doctor', entityId: doctorId, data: { amountPoisha, note } } });
    return e;
  }

  /** The doctor's money at a glance: unpaid balance, this month's earnings, payouts and recent lines. */
  async statement(doctorId: string, now = new Date()) {
    const month = dhakaMonthKey(now);
    const { start } = dhakaMonthRange(month);
    const [unpaid, pending, earnedMonth, sessionsMonth, payouts, entries] = await Promise.all([
      this.prisma.doctorLedgerEntry.aggregate({ where: { doctorId, payoutId: null, type: { in: ['EARNING', 'ADJUSTMENT'] } }, _sum: { amountPoisha: true } }),
      this.prisma.doctorPayout.aggregate({ where: { doctorId, status: 'PENDING' }, _sum: { amountPoisha: true } }),
      this.prisma.doctorLedgerEntry.aggregate({ where: { doctorId, type: 'EARNING', createdAt: { gte: start } }, _sum: { amountPoisha: true } }),
      this.prisma.doctorLedgerEntry.count({ where: { doctorId, type: 'EARNING', createdAt: { gte: start } } }),
      this.prisma.doctorPayout.findMany({ where: { doctorId }, orderBy: { month: 'desc' }, take: 24 }),
      this.prisma.doctorLedgerEntry.findMany({ where: { doctorId }, orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    const s = await this.settings.get();
    return {
      month,
      commissionPct: s.doctorCommissionPct,
      unpaidPoisha: unpaid._sum.amountPoisha ?? 0,
      pendingPayoutPoisha: pending._sum.amountPoisha ?? 0,
      earnedMonthPoisha: earnedMonth._sum.amountPoisha ?? 0,
      sessionsMonth,
      payouts,
      entries,
    };
  }
}

@Module({ imports: [SettingsModule, PushModule], providers: [LiveDesk, DoctorLedger, PartnerBilling], exports: [LiveDesk, DoctorLedger, PartnerBilling] })
export class LiveDeskModule {}
