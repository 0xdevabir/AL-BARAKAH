import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { z } from 'zod';
import type { meetingLinkSchema, meetingRescheduleSchema, meetingScheduleSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { badRequest, conflict, ENV, type Env, notFound, PRISMA } from '@albarakah/nest-common';
import { type Alert, Alerts } from '../notifications/alerts.js';
import { GoogleCalendar } from './google-calendar.js';

/** Both sides are reminded this long before the call. */
export const REMIND_MINUTES = 10;
/** A call nobody ended is closed this long after its slot. */
const AUTO_END_MINUTES = 30;
/** Follow-up calls can be booked this far ahead. */
const MAX_AHEAD_DAYS = 120;


export const fmtDhaka = (d: Date) =>
  d.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

const MEETING_INCLUDE = {
  doctor: { select: { id: true, userId: true, meetLink: true, googleToken: true, user: { select: { name: true, email: true, phone: true } } } },
  consultation: {
    select: {
      id: true, code: true, status: true, organizationId: true, patientName: true, patientPhone: true, channel: true,
      customer: { select: { name: true, email: true } },
    },
  },
} as const;

type MeetingRow = Awaited<ReturnType<MeetingsService['load']>>;

/**
 * Calls the doctor schedules with a patient: the visit itself, or a follow-up after it. They run on our own audio
 * call (calls.controller.ts), so the link just opens the visit. A doctor who connected Google may choose a Meet
 * call instead, which becomes a Calendar event with its own link. Either way both sides get an inbox row,
 * an SMS for the patient, a 10-minute reminder and a "join now" alert, live in any portal they have open.
 */
@Injectable()
export class MeetingsService {
  private readonly log = new Logger('Meetings');

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(ENV) private readonly env: Env,
    private readonly google: GoogleCalendar,
    private readonly alerts: Alerts,
  ) {}

  // ---- links ----------------------------------------------------------------------------------

  /**
   * A stable, unguessable token for a QR code: `rx-share` keeps the prescription, `phone` opens the chat and call of
   * one visit on the patient's own phone. One never works as the other.
   */
  private token(purpose: 'rx-share' | 'phone', consultationId: string) {
    return createHmac('sha256', this.env.JWT_SECRET).update(`${purpose}:v1:${consultationId}`).digest('base64url').slice(0, 32);
  }

  private checkToken(purpose: 'rx-share' | 'phone', consultationId: string, token?: string) {
    const want = Buffer.from(this.token(purpose, consultationId));
    const got = Buffer.from(typeof token === 'string' ? token : '');
    return got.length === want.length && timingSafeEqual(got, want);
  }

  checkShareToken(consultationId: string, token?: string) {
    return this.checkToken('rx-share', consultationId, token);
  }

  checkPhoneToken(consultationId: string, token?: string) {
    return this.checkToken('phone', consultationId, token);
  }

  /** The token sits after the #, so it is never sent to a web server or written to its logs. */
  phoneUrl(consultationId: string) {
    return `${this.env.STORE_URL.replace(/\/$/, '')}/c#${encodeURIComponent(consultationId)}.${this.token('phone', consultationId)}`;
  }

  shareUrl(consultationId: string) {
    return `${this.env.STORE_URL.replace(/\/$/, '')}/r?c=${encodeURIComponent(consultationId)}&t=${this.token('rx-share', consultationId)}`;
  }

  /** Where the patient takes the call: their booking page, or the chat page on their own phone for a centre's patient. */
  private patientLink(m: { consultation: { id: string; organizationId: string | null } }) {
    return m.consultation.organizationId ? this.phoneUrl(m.consultation.id) : `${this.env.STORE_URL.replace(/\/$/, '')}/doctors/bookings/${m.consultation.id}`;
  }

  // ---- doctor actions -------------------------------------------------------------------------

  async schedule(doctorId: string, consultationId: string, input: z.output<typeof meetingScheduleSchema>, now = new Date()) {
    const c = await this.prisma.consultation.findFirst({
      where: { id: consultationId, doctorId },
      select: { id: true, code: true, status: true, organizationId: true, customerId: true, customer: { select: { email: true } } },
    });
    if (!c) throw notFound('Booking not found');
    if (!['CONFIRMED', 'COMPLETED', 'NO_SHOW'].includes(c.status)) throw conflict('BOOKING_CLOSED', 'This booking was cancelled; there is nobody to call');
    const startsAt = new Date(input.startsAt);
    if (startsAt.getTime() < now.getTime() - 5 * 60_000) throw badRequest('IN_THE_PAST', 'Pick a time from now on');
    if (startsAt.getTime() > now.getTime() + MAX_AHEAD_DAYS * 86_400_000) throw badRequest('TOO_FAR', `Schedule within ${MAX_AHEAD_DAYS} days`);
    const endsAt = new Date(startsAt.getTime() + input.durationMinutes * 60_000);
    const clash = await this.prisma.meeting.findFirst({
      where: { doctorId, status: { in: ['SCHEDULED', 'LIVE'] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      select: { title: true, startsAt: true },
    });
    if (clash) throw conflict('MEETING_CLASH', `You already have “${clash.title}” at ${fmtDhaka(clash.startsAt)}`);

    const doctor = await this.prisma.doctor.findUniqueOrThrow({ where: { id: doctorId }, select: { user: { select: { name: true } } } });
    const provider = input.provider ?? 'LINK';
    const followUp = c.status !== 'CONFIRMED';
    const title = `${followUp ? 'Follow-up' : 'Consultation'} with ${doctor.user.name}`;
    let joinUrl: string;
    let calendarEventId: string | null = null;
    if (provider === 'GOOGLE_MEET') {
      // A kiosk's account belongs to the centre, so the student is not invited by email; they scan the QR instead.
      const attendees = !c.organizationId && c.customer.email ? [c.customer.email] : [];
      const ev = await this.google.createEvent(doctorId, {
        summary: `${title} · BarakaBari ${c.code}`,
        description: [input.agenda, `Booking ${c.code}. Join from the BarakaBari app or with this Meet link.`].filter(Boolean).join('\n\n'),
        startsAt, endsAt, attendees,
      });
      joinUrl = ev.meetUrl;
      calendarEventId = ev.eventId;
    } else {
      joinUrl = input.joinUrl ?? this.patientLink({ consultation: c });
    }
    const m = await this.prisma.meeting.create({
      data: { consultationId: c.id, doctorId, customerId: c.customerId, title, agenda: input.agenda, startsAt, endsAt, provider, joinUrl, calendarEventId },
    });
    await this.prisma.auditLog.create({ data: { action: 'meeting.schedule', entity: 'Meeting', entityId: m.id, data: { consultationId: c.id, provider } } });
    const row = await this.load(m.id);
    await this.announce(row, 'scheduled');
    // Already due: the reminder and "join now" go out right away instead of on the next worker tick.
    if (startsAt.getTime() <= now.getTime() + REMIND_MINUTES * 60_000) await this.tick(now);
    return this.view(await this.load(m.id));
  }

  /**
   * A scheduled booking the doctor accepts becomes a call both sides are reminded of. Best effort: the booking
   * itself is already confirmed.
   */
  async forAcceptedBooking(consultationId: string) {
    try {
      const c = await this.prisma.consultation.findUnique({
        where: { id: consultationId },
        select: { id: true, kind: true, channel: true, status: true, doctorId: true, startsAt: true, endsAt: true, meetings: { select: { id: true }, take: 1 } },
      });
      if (!c?.doctorId || c.kind !== 'SCHEDULED' || c.status !== 'CONFIRMED' || c.channel === 'WHATSAPP' || c.meetings.length) return;
      const minutes = Math.max(5, Math.round((c.endsAt.getTime() - c.startsAt.getTime()) / 60_000));
      await this.schedule(c.doctorId, c.id, { startsAt: c.startsAt.toISOString(), durationMinutes: Math.min(120, minutes), agenda: '' });
    } catch (err) {
      this.log.warn(`No call scheduled for ${consultationId}: ${err}`);
    }
  }

  async reschedule(doctorId: string, id: string, input: z.output<typeof meetingRescheduleSchema>, now = new Date()) {
    const m = await this.ownMeeting(doctorId, id);
    if (m.status !== 'SCHEDULED') throw conflict('MEETING_STARTED', 'Only a call that has not started can be moved');
    const startsAt = new Date(input.startsAt);
    if (startsAt.getTime() < now.getTime() - 5 * 60_000) throw badRequest('IN_THE_PAST', 'Pick a time from now on');
    const minutes = input.durationMinutes ?? Math.round((m.endsAt.getTime() - m.startsAt.getTime()) / 60_000);
    const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
    if (m.calendarEventId) {
      await this.google.moveEvent(doctorId, m.calendarEventId, { summary: m.title, description: m.agenda, startsAt, endsAt, attendees: this.attendees(m) });
    }
    await this.prisma.meeting.update({ where: { id }, data: { startsAt, endsAt, remindedAt: null, startedAt: null } });
    const row = await this.load(id);
    await this.announce(row, 'changed');
    return this.view(row);
  }

  /** Binds a new Meet room to the call; the patient is told the new link. */
  async bindLink(doctorId: string, id: string, input: z.output<typeof meetingLinkSchema>) {
    const m = await this.ownMeeting(doctorId, id);
    if (m.status === 'CANCELLED' || m.status === 'ENDED') throw conflict('MEETING_CLOSED', 'This call is closed. Schedule a new one.');
    if (m.joinUrl === input.joinUrl) return this.view(m);
    await this.prisma.meeting.update({ where: { id }, data: { joinUrl: input.joinUrl } });
    await this.prisma.auditLog.create({ data: { action: 'meeting.link', entity: 'Meeting', entityId: id, data: { consultationId: m.consultationId } } });
    const row = await this.load(id);
    await this.announce(row, 'link');
    return this.view(row);
  }

  async cancel(doctorId: string, id: string) {
    const m = await this.ownMeeting(doctorId, id);
    if (m.status === 'ENDED' || m.status === 'CANCELLED') return this.view(m);
    await this.prisma.meeting.update({ where: { id }, data: { status: 'CANCELLED' } });
    if (m.calendarEventId) await this.google.cancelEvent(doctorId, m.calendarEventId);
    const row = await this.load(id);
    await this.announce(row, 'cancelled');
    return this.view(row);
  }

  /** "Start now": the patient is told to join at once, whatever time was booked. */
  async start(doctorId: string, id: string, now = new Date()) {
    const m = await this.ownMeeting(doctorId, id);
    if (m.status === 'CANCELLED' || m.status === 'ENDED') throw conflict('MEETING_CLOSED', 'This call is closed. Schedule a new one.');
    const span = m.endsAt.getTime() - m.startsAt.getTime();
    const early = m.startsAt > now;
    await this.prisma.meeting.update({
      where: { id },
      data: { status: 'LIVE', startedAt: now, remindedAt: m.remindedAt ?? now, ...(early ? { startsAt: now, endsAt: new Date(now.getTime() + span) } : {}) },
    });
    const row = await this.load(id);
    if (!m.startedAt) await this.announce(row, 'live');
    return this.view(row);
  }

  async end(doctorId: string, id: string) {
    await this.ownMeeting(doctorId, id);
    await this.prisma.meeting.updateMany({ where: { id, status: { in: ['SCHEDULED', 'LIVE'] } }, data: { status: 'ENDED' } });
    return this.view(await this.load(id));
  }

  /** The patient cancelled the booking: its open calls go too. */
  async cancelForConsultation(consultationId: string) {
    const open = await this.prisma.meeting.findMany({ where: { consultationId, status: { in: ['SCHEDULED', 'LIVE'] } }, select: { id: true, doctorId: true } });
    for (const m of open) await this.cancel(m.doctorId, m.id).catch((err) => this.log.warn(`Could not cancel call ${m.id}: ${err}`));
  }

  /** The patient moved the booking to another slot: the call for that slot moves with it. */
  async followBooking(consultationId: string, from: Date, startsAt: Date, endsAt: Date) {
    const m = await this.prisma.meeting.findFirst({ where: { consultationId, status: 'SCHEDULED', startsAt: from }, select: { id: true, doctorId: true } });
    if (!m) return;
    const durationMinutes = Math.min(120, Math.max(5, Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000)));
    await this.reschedule(m.doctorId, m.id, { startsAt: startsAt.toISOString(), durationMinutes }).catch((err) => this.log.warn(`Could not move call ${m.id}: ${err}`));
  }

  // ---- reads ----------------------------------------------------------------------------------

  async forConsultation(consultationId: string) {
    const rows = await this.prisma.meeting.findMany({ where: { consultationId }, orderBy: { startsAt: 'asc' }, include: MEETING_INCLUDE });
    return rows.map((m) => this.view(m));
  }

  /** Calls the user is part of, as patient (or kiosk desk) or as doctor, from those still running onwards. */
  async forUser(userId: string, scope: 'upcoming' | 'past' = 'upcoming', now = new Date()) {
    const mine = { OR: [{ customerId: userId }, { doctor: { userId } }] };
    const rows = await this.prisma.meeting.findMany({
      where: scope === 'upcoming'
        ? { ...mine, status: { in: ['SCHEDULED', 'LIVE'] }, endsAt: { gte: new Date(now.getTime() - AUTO_END_MINUTES * 60_000) } }
        : { AND: [mine, { OR: [{ status: { in: ['ENDED', 'CANCELLED'] } }, { endsAt: { lt: now } }] }] },
      orderBy: { startsAt: scope === 'upcoming' ? 'asc' : 'desc' },
      take: 50,
      include: MEETING_INCLUDE,
    });
    return rows.map((m) => this.view(m, userId));
  }

  /** Ours unless the link leads to someone else's service, such as Google Meet. */
  isOwnCall(joinUrl: string) {
    return joinUrl.startsWith(`${this.env.STORE_URL.replace(/\/$/, '')}/`) || joinUrl.startsWith('https://meet.jit.si/');
  }

  view(m: MeetingRow, viewerId?: string) {
    const own = this.isOwnCall(m.joinUrl);
    return {
      /** True when the call runs in our own audio call; there is then no outside link to open. */
      own,
      id: m.id, consultationId: m.consultationId, code: m.consultation.code, title: m.title, agenda: m.agenda,
      startsAt: m.startsAt, endsAt: m.endsAt, provider: m.provider, status: m.status, joinUrl: own ? '' : m.joinUrl,
      doctor: { name: m.doctor.user.name },
      patient: { name: m.consultation.patientName || m.consultation.customer.name || 'Patient' },
      ...(viewerId ? { role: m.doctor.userId === viewerId ? 'doctor' : 'patient' } : {}),
    };
  }

  // ---- the worker: every minute ---------------------------------------------------------------

  async tick(now = new Date()) {
    const soon = new Date(now.getTime() + REMIND_MINUTES * 60_000);
    const remind = await this.prisma.meeting.findMany({ where: { status: 'SCHEDULED', remindedAt: null, startsAt: { gt: now, lte: soon } }, take: 200, select: { id: true } });
    for (const { id } of remind) {
      // The guarded update is what lets several workers run without sending twice.
      const r = await this.prisma.meeting.updateMany({ where: { id, remindedAt: null }, data: { remindedAt: now } });
      if (r.count) await this.announce(await this.load(id), 'reminder');
    }
    const due = await this.prisma.meeting.findMany({ where: { status: 'SCHEDULED', startsAt: { lte: now }, endsAt: { gt: now } }, take: 200, select: { id: true } });
    for (const { id } of due) {
      const r = await this.prisma.meeting.updateMany({ where: { id, status: 'SCHEDULED' }, data: { status: 'LIVE', startedAt: now, remindedAt: now } });
      if (r.count) await this.announce(await this.load(id), 'live');
    }
    await this.prisma.meeting.updateMany({
      where: { status: { in: ['SCHEDULED', 'LIVE'] }, endsAt: { lt: new Date(now.getTime() - AUTO_END_MINUTES * 60_000) } },
      data: { status: 'ENDED' },
    });
  }

  // ---- internals ------------------------------------------------------------------------------

  load(id: string) {
    return this.prisma.meeting.findUniqueOrThrow({ where: { id }, include: MEETING_INCLUDE });
  }

  private async ownMeeting(doctorId: string, id: string) {
    const m = await this.prisma.meeting.findFirst({ where: { id, doctorId }, include: MEETING_INCLUDE });
    if (!m) throw notFound('Call not found');
    return m;
  }

  private attendees(m: MeetingRow) {
    return !m.consultation.organizationId && m.consultation.customer.email ? [m.consultation.customer.email] : [];
  }

  /** Tells both sides, in the inbox and live; the patient is also texted, since they may not have the app open. */
  private async announce(m: MeetingRow, what: 'scheduled' | 'changed' | 'link' | 'cancelled' | 'reminder' | 'live') {
    const when = fmtDhaka(m.startsAt);
    const doctorName = m.doctor.user.name;
    const patient = m.consultation.patientName || m.consultation.customer.name || 'your patient';
    const patientUrl = this.patientLink(m);
    const event = {
      type: `meeting.${what}` as const, meetingId: m.id, consultationId: m.consultationId, title: m.title, startsAt: m.startsAt.toISOString(),
    };
    const copy = {
      scheduled: { p: `Call booked: ${when}`, d: `Call with ${patient} booked for ${when}`, sms: `${doctorName} booked a call with you for ${when}. Join here: ${patientUrl}` },
      changed: { p: `Call moved to ${when}`, d: `Call with ${patient} moved to ${when}`, sms: `Your call with ${doctorName} moved to ${when}. ${patientUrl}` },
      link: { p: 'New link for your call', d: `New link for the call with ${patient}`, sms: `${doctorName} set a new link for your call on ${when}. Join here: ${patientUrl}` },
      cancelled: { p: `Call on ${when} was cancelled`, d: `Call with ${patient} on ${when} cancelled`, sms: `Your call with ${doctorName} on ${when} was cancelled.` },
      reminder: { p: `Your call starts in ${REMIND_MINUTES} minutes`, d: `Call with ${patient} in ${REMIND_MINUTES} minutes`, sms: '' },
      live: { p: `${doctorName} is ready for your call`, d: `Your call with ${patient} is starting`, sms: `${doctorName} is ready to call you. Open this page: ${patientUrl}` },
    }[what];
    const patientSms = copy.sms && m.consultation.patientPhone ? { to: m.consultation.patientPhone, text: copy.sms } : undefined;
    const alerts: Alert[] = [
      {
        userId: m.customerId, kind: `meeting.${what}`, title: copy.p, body: m.title,
        link: m.consultation.organizationId ? `/session/${m.consultationId}` : `/doctors/bookings/${m.consultationId}`, event, sms: patientSms,
        // A kiosk's account email belongs to the centre, not the student.
        email: m.consultation.organizationId ? undefined : { to: m.consultation.customer.email, subject: copy.p, text: `${copy.p}\n\n${m.title}\nJoin: ${patientUrl}` },
      },
      {
        userId: m.doctor.userId, kind: `meeting.${what}`, title: copy.d, body: m.title,
        link: `/doctor/bookings?id=${m.consultationId}`, event,
        email: what === 'reminder' || what === 'live' ? undefined : { to: m.doctor.user.email, subject: copy.d, text: this.isOwnCall(m.joinUrl) ? copy.d : `${copy.d}\nLink: ${m.joinUrl}` },
      },
    ];
    await this.alerts.send(alerts);
  }
}
