import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { dhakaHour, dhakaMonthKey, dhakaMonthRange, dhakaWeekday, previousMonthKey } from '@albarakah/domain';
import { type AuthUser, CurrentUser, notFound, PRISMA, RequirePermission } from '@albarakah/nest-common';
import { readRx } from './rx.js';

/** Visits that count as having seen (or tried to see) the patient. */
const SEEN = ['CONFIRMED', 'COMPLETED', 'NO_SHOW'] as const;
/** Enough rows for years of a busy practice; the lists are summarised before they leave the server. */
const MAX_ROWS = 5000;

/** Diagnoses are typed by hand, so "Viral fever", "viral fever." and "Viral  Fever" are one. */
const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function tally(values: string[], top: number) {
  const m = new Map<string, { label: string; value: number }>();
  for (const v of values) {
    const k = normal(v);
    if (!k) continue;
    const e = m.get(k);
    if (e) e.value += 1;
    else m.set(k, { label: v.trim(), value: 1 });
  }
  return [...m.values()].sort((a, b) => b.value - a.value).slice(0, top);
}

/** The last `n` Dhaka months, oldest first, ending with the current one. */
function lastMonths(n: number) {
  const out = [dhakaMonthKey(new Date())];
  while (out.length < n) out.unshift(previousMonthKey(out[0]!));
  return out;
}

/**
 * The doctor's own practice: every patient they have seen, one patient's chart, and how the practice is going.
 * A doctor only ever sees patients who booked them. Kiosk bookings are left out of the patient list, since the
 * account is shared by a whole medical centre and belongs to nobody in particular.
 */
@Controller()
export class PracticeController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  private async doctorId(userId: string) {
    const d = await this.prisma.doctor.findUnique({ where: { userId }, select: { id: true } });
    if (!d) throw notFound('Doctor profile not found');
    return d.id;
  }

  /** Every patient this doctor has seen, most recent first, with enough to triage the list at a glance. */
  @RequirePermission('doctor:work')
  @Get('doctor/patients')
  async patients(@CurrentUser() u: AuthUser) {
    const doctorId = await this.doctorId(u.id);
    const rows = await this.prisma.consultation.findMany({
      where: { doctorId, organizationId: null, status: { in: [...SEEN] } },
      orderBy: { startsAt: 'desc' },
      take: MAX_ROWS,
      select: { customerId: true, startsAt: true, status: true, reason: true, prescription: true, prescribedAt: true, patientPhone: true, customer: { select: { name: true } } },
    });
    const now = Date.now();
    const byPatient = new Map<string, {
      id: string; name: string; phone: string; visits: number; completed: number; noShows: number;
      firstVisit: Date; lastVisit: Date | null; nextVisit: Date | null; lastDiagnosis: string | null; followUpDue: Date | null;
    }>();
    for (const r of rows) {
      let p = byPatient.get(r.customerId);
      if (!p) {
        p = {
          id: r.customerId, name: r.customer.name || 'Patient', phone: r.patientPhone, visits: 0, completed: 0, noShows: 0,
          firstVisit: r.startsAt, lastVisit: null, nextVisit: null, lastDiagnosis: null, followUpDue: null,
        };
        byPatient.set(r.customerId, p);
      }
      p.visits += 1;
      p.firstVisit = r.startsAt;
      if (r.status === 'COMPLETED') p.completed += 1;
      if (r.status === 'NO_SHOW') p.noShows += 1;
      const at = r.startsAt.getTime();
      // Rows come newest first, so the first past visit seen is the latest one and the last future one is the soonest.
      if (r.status === 'CONFIRMED' && at >= now) p.nextVisit = r.startsAt;
      else if (!p.lastVisit) p.lastVisit = r.startsAt;
      const rx = r.status === 'COMPLETED' ? readRx(r.prescription) : null;
      if (rx && p.lastDiagnosis === null) {
        p.lastDiagnosis = rx.diagnosis || '';
        // A follow-up the doctor asked for, which the patient has not yet booked.
        if (rx.followUpDays) p.followUpDue = new Date((r.prescribedAt ?? r.startsAt).getTime() + rx.followUpDays * 86_400_000);
      }
    }
    const profiles = await this.prisma.patientProfile.findMany({
      where: { userId: { in: [...byPatient.keys()] } },
      select: { userId: true, allergies: true, conditions: true, dateOfBirth: true, sex: true },
    });
    const health = new Map(profiles.map((p) => [p.userId, p]));
    return [...byPatient.values()].map((p) => {
      const h = health.get(p.id);
      return {
        ...p,
        lastDiagnosis: p.lastDiagnosis || null,
        // Once they have booked again, the follow-up is taken care of.
        followUpDue: p.followUpDue && !p.nextVisit ? p.followUpDue : null,
        allergies: h?.allergies ?? '',
        conditions: h?.conditions ?? '',
        dateOfBirth: h?.dateOfBirth ?? null,
        sex: h?.sex ?? '',
      };
    });
  }

  /** One patient's chart: their health profile, what they were treated for, and what they were given over time. */
  @RequirePermission('doctor:work')
  @Get('doctor/patients/:customerId/chart')
  async chart(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string) {
    const doctorId = await this.doctorId(u.id);
    const visits = await this.prisma.consultation.findMany({
      where: { doctorId, customerId, organizationId: null, status: { in: [...SEEN] } },
      orderBy: { startsAt: 'desc' },
      take: 200,
      select: { id: true, startsAt: true, status: true, prescription: true, rating: true, review: true },
    });
    if (!visits.length) throw notFound('Patient not found');
    const [user, health] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: customerId }, select: { name: true, createdAt: true } }),
      this.prisma.patientProfile.findUnique({ where: { userId: customerId } }),
    ]);
    const rxs = visits.filter((v) => v.status === 'COMPLETED').map((v) => ({ at: v.startsAt, rx: readRx(v.prescription) })).filter((x) => x.rx);
    // Each medicine with how often and when it was last given, so repeats and long courses stand out.
    const meds = new Map<string, { medicine: string; times: number; last: Date; lastDose: string; lastFrequency: string }>();
    for (const { at, rx } of rxs) {
      for (const i of rx!.items) {
        const k = normal(i.medicine);
        if (!k) continue;
        const m = meds.get(k);
        if (m) m.times += 1;
        else meds.set(k, { medicine: i.medicine.trim(), times: 1, last: at, lastDose: i.dose ?? '', lastFrequency: i.frequency ?? '' });
      }
    }
    const rated = visits.filter((v) => v.rating);
    return {
      patient: { id: customerId, name: user?.name ?? '', since: user?.createdAt ?? null },
      health: health
        ? { dateOfBirth: health.dateOfBirth, sex: health.sex, weightKg: health.weightKg, bloodGroup: health.bloodGroup, allergies: health.allergies, conditions: health.conditions, medications: health.medications, updatedAt: health.updatedAt }
        : null,
      stats: {
        visits: visits.length,
        completed: visits.filter((v) => v.status === 'COMPLETED').length,
        noShows: visits.filter((v) => v.status === 'NO_SHOW').length,
        rating: rated.length ? Math.round((rated.reduce((s, v) => s + v.rating!, 0) / rated.length) * 10) / 10 : null,
      },
      diagnoses: tally(rxs.map((x) => x.rx!.diagnosis ?? ''), 10),
      medicines: [...meds.values()].sort((a, b) => b.times - a.times || b.last.getTime() - a.last.getTime()),
      reviews: rated.filter((v) => v.review).map((v) => ({ at: v.startsAt, rating: v.rating, review: v.review })),
    };
  }

  /** How the practice is going over the last few months: workload, earnings, patients, ratings and what is treated. */
  @RequirePermission('doctor:work')
  @Get('doctor/insights')
  async insights(@CurrentUser() u: AuthUser, @Query('months') monthsParam?: string) {
    const doctorId = await this.doctorId(u.id);
    const n = [3, 6, 12].includes(Number(monthsParam)) ? Number(monthsParam) : 6;
    const months = lastMonths(n);
    const from = dhakaMonthRange(months[0]!).start;
    const [rows, ledger, firsts, allRatings] = await Promise.all([
      this.prisma.consultation.findMany({
        where: { doctorId, startsAt: { gte: from, lte: new Date() }, status: { in: ['COMPLETED', 'NO_SHOW', 'CANCELLED'] } },
        take: MAX_ROWS,
        select: { startsAt: true, endsAt: true, status: true, kind: true, channel: true, customerId: true, organizationId: true, prescription: true, cancelledBy: true },
      }),
      this.prisma.doctorLedgerEntry.findMany({ where: { doctorId, type: 'EARNING', createdAt: { gte: from } }, select: { amountPoisha: true, createdAt: true } }),
      // Each patient's first completed visit, to tell new patients from returning ones.
      this.prisma.consultation.groupBy({ by: ['customerId'], where: { doctorId, status: 'COMPLETED', organizationId: null }, _min: { startsAt: true } }),
      this.prisma.consultation.findMany({
        where: { doctorId, ratedAt: { not: null } },
        orderBy: { ratedAt: 'desc' },
        take: MAX_ROWS,
        select: { rating: true, review: true, ratedAt: true, patientName: true, customer: { select: { name: true } } },
      }),
    ]);

    const firstOf = new Map(firsts.map((f) => [f.customerId, f._min.startsAt?.getTime() ?? 0]));
    const monthly = new Map(months.map((m) => [m, { month: m, completed: 0, noShows: 0, cancelled: 0, earnedPoisha: 0, newPatients: 0, returning: 0, minutes: 0 }]));
    const hours = Array.from({ length: 24 }, () => 0);
    const weekdays = Array.from({ length: 7 }, () => 0);
    const channels = new Map<string, number>();
    let instant = 0;
    const diagnoses: string[] = [];
    const medicines: string[] = [];
    let itemsTotal = 0;
    let rxCount = 0;

    for (const r of rows) {
      const m = monthly.get(dhakaMonthKey(r.startsAt));
      if (!m) continue;
      if (r.status === 'CANCELLED') {
        m.cancelled += 1;
        continue;
      }
      if (r.status === 'NO_SHOW') {
        m.noShows += 1;
        continue;
      }
      m.completed += 1;
      m.minutes += Math.max(0, Math.round((r.endsAt.getTime() - r.startsAt.getTime()) / 60_000));
      if (!r.organizationId) {
        if (firstOf.get(r.customerId) === r.startsAt.getTime()) m.newPatients += 1;
        else m.returning += 1;
      }
      hours[Math.floor(dhakaHour(r.startsAt))]! += 1;
      weekdays[dhakaWeekday(r.startsAt)]! += 1;
      channels.set(r.channel, (channels.get(r.channel) ?? 0) + 1);
      if (r.kind === 'INSTANT') instant += 1;
      const rx = readRx(r.prescription);
      if (rx) {
        rxCount += 1;
        itemsTotal += rx.items.length;
        if (rx.diagnosis) diagnoses.push(rx.diagnosis);
        medicines.push(...rx.items.map((i) => i.medicine));
      }
    }
    for (const e of ledger) {
      const m = monthly.get(dhakaMonthKey(e.createdAt));
      if (m) m.earnedPoisha += e.amountPoisha;
    }

    const series = [...monthly.values()];
    const total = series.reduce(
      (t, m) => ({ completed: t.completed + m.completed, noShows: t.noShows + m.noShows, cancelled: t.cancelled + m.cancelled, earnedPoisha: t.earnedPoisha + m.earnedPoisha, newPatients: t.newPatients + m.newPatients, returning: t.returning + m.returning }),
      { completed: 0, noShows: 0, cancelled: 0, earnedPoisha: 0, newPatients: 0, returning: 0 },
    );
    const stars = [1, 2, 3, 4, 5].map((s) => ({ stars: s, count: allRatings.filter((r) => r.rating === s).length }));
    const rated = allRatings.filter((r) => r.rating);
    return {
      months: n,
      series,
      total,
      instant,
      rxRate: total.completed ? rxCount / total.completed : 0,
      avgItems: rxCount ? Math.round((itemsTotal / rxCount) * 10) / 10 : 0,
      hours,
      weekdays,
      channels: [...channels].map(([channel, count]) => ({ channel, count })).sort((a, b) => b.count - a.count),
      diagnoses: tally(diagnoses, 8),
      medicines: tally(medicines, 8),
      rating: {
        average: rated.length ? Math.round((rated.reduce((s, r) => s + r.rating!, 0) / rated.length) * 10) / 10 : null,
        count: rated.length,
        stars,
        recent: rated.filter((r) => r.review).slice(0, 6).map((r) => ({ rating: r.rating, review: r.review, at: r.ratedAt, patient: (r.patientName || r.customer.name || 'Patient').split(' ')[0] })),
      },
    };
  }
}
