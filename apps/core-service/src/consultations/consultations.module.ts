import { Body, Controller, Get, Inject, Injectable, Module, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  availabilitySchema, bookConsultationSchema, consultationRespondSchema, consultationStatusSchema, dailyMinutes, doctorDutySchema,
  doctorProfileSchema, doctorSchema, instantConsultSchema, SPECIALIST_DAILY_MINUTES, staffActiveSchema, staffSchema, visitPhotoSchema,
} from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { careArea, consultationSlots, doctorSuits, routeArea, dhakaDayStart, dhakaMonthKey, dhakaMonthRange, RX_VALID_DAYS } from '@albarakah/domain';
import { Redis } from 'ioredis';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, MailService, Public, RequirePermission, SessionService } from '@albarakah/nest-common';
import { badRequest, conflict, isKioskPhone, notFound, ZodPipe } from '@albarakah/nest-common';
import { PRISMA, REDIS } from '@albarakah/nest-common';
import { activeAdminIds, emailRx, notify, rxText } from '../notifications/notify.js';
import { MeetingsModule } from '../meetings/meetings.module.js';
import { MeetingsService } from '../meetings/meetings.service.js';
import { shortCode } from '../orders/orders.service.js';
import { SettingsModule, SettingsService } from '../settings/settings.module.js';
import { StorageModule, StorageService } from '../storage/storage.module.js';
import { DoctorOnboardingController } from './doctor-onboarding.controller.js';
import { DoctorLedger, doctorDutyKey, DUTY_TTL, INSTANT_MINUTES, LiveDesk, LiveDeskModule } from './live-desk.module.js';
import { LiveController } from './live.controller.js';
import { PartnerController } from './partner.controller.js';
import { PartnerTeam } from './partner-team.js';
import { PracticeController } from './practice.controller.js';
import { readRx, rxCart } from './rx.js';

import { trackCentrePatient } from './centre-patients.js';
import { RxReader } from './rx-reader.js';
export { doctorDutyKey } from './live-desk.module.js';

const HOLD_MS = 10 * 60_000;
const BOOKING_DAYS = 14;

@Injectable()
export class ConsultationsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly settings: SettingsService,
    private readonly desk: LiveDesk,
    private readonly meetings: MeetingsService,
  ) {}

  /**
   * "See a doctor now". The triage decides which kind of doctor should see the patient; once paid (or straight
   * away from a partner's kiosk, which is billed monthly) every suitable live doctor is alerted and the first
   * to pick it up takes the call.
   */
  async instant(user: { id: string; phone: string; kioskOrgId: string | null }, input: z.output<typeof instantConsultSchema>, now = new Date()) {
    await this.releaseExpiredHolds();
    const org = user.kioskOrgId ? await this.prisma.organization.findFirst({ where: { id: user.kioskOrgId, isActive: true } }) : null;
    if (user.kioskOrgId && !org) throw conflict('KIOSK_INACTIVE', 'This kiosk is switched off. Please contact the medical centre.');
    if (org && !input.patientName) throw badRequest('PATIENT_NAME', 'Enter the name of the student seeing the doctor');
    // Only a picture uploaded for this centre or this person, so nobody can attach someone else's file.
    if (input.photoKey && (!input.photoKey.startsWith(`faces/${org?.id ?? user.id}/`) || input.photoKey.includes('..'))) throw badRequest('INVALID_FILE', 'Take the photo again');
    // One request at a time: a second tap, or a refresh mid-payment, returns the one already open. A kiosk
    // queues many students at once, so there it only catches the same student being sent twice.
    const open = await this.prisma.consultation.findFirst({
      where: org
        ? {
            customerId: user.id, kind: 'INSTANT', status: 'CONFIRMED', doctorId: null,
            ...(input.memberId ? { memberId: input.memberId } : { patientName: { equals: input.patientName, mode: 'insensitive' as const } }),
          }
        : {
            customerId: user.id, kind: 'INSTANT',
            OR: [{ status: 'HOLD' }, { status: 'CONFIRMED', doctorId: null }, { status: 'CONFIRMED', endsAt: { gte: now } }],
          },
      orderBy: { createdAt: 'desc' },
    });
    if (open) return open;
    const live = await this.desk.liveDoctors();
    // A centre's student costs nothing until a doctor sees them, so there it is enough that a doctor's device can be
    // alerted. Someone paying first needs a doctor who is live now.
    if (!live.length && !(org && (await this.desk.reachableDoctors()).length)) throw conflict('NO_DOCTOR_ON_DUTY', 'No doctor is live right now. Please try again in a few minutes, or book a specialist.');
    const s = await this.settings.get();
    const area = input.triage ? routeArea(input.triage) : 'general';
    const patientId = org ? await trackCentrePatient(this.prisma, org.id, { ...input, name: input.patientName! }, now) : null;
    const c = await this.prisma.consultation.create({
      data: {
        code: shortCode('DC'), kind: 'INSTANT', channel: 'IN_APP', doctorId: null, customerId: user.id,
        // Until a doctor picks it up, startsAt is when the patient started waiting.
        startsAt: now, endsAt: new Date(now.getTime() + INSTANT_MINUTES * 60_000),
        feePoisha: org ? (org.ratePoisha ?? s.instantConsultFeePoisha) : s.instantConsultFeePoisha,
        status: org ? 'CONFIRMED' : 'HOLD',
        holdExpiresAt: org ? null : new Date(now.getTime() + HOLD_MS),
        reason: input.reason, patientPhone: input.patientPhone ?? (isKioskPhone(user.phone) ? '' : user.phone),
        specialty: area, triage: input.triage ?? undefined,
        organizationId: org?.id ?? null, patientName: input.patientName ?? null, memberId: input.memberId ?? null,
        photoKey: input.photoKey ?? null, patientId,
      },
    });
    if (org) await this.desk.broadcast(c.id);
    return c;
  }

  /**
   * A doctor takes or declines a paid booking assigned to them. A declined instant call goes back on the live
   * board for another doctor; a declined booked slot is cancelled and flagged for a refund.
   */
  async respond(doctorId: string, id: string, accept: boolean, actorId: string, reason?: string) {
    const c = await this.prisma.consultation.findFirst({ where: { id, doctorId, status: 'CONFIRMED', acceptedAt: null } });
    if (!c) throw conflict('NOT_PENDING', 'This consultation is not waiting for you any more');
    const now = new Date();
    if (accept) {
      const r = await this.prisma.consultation.updateMany({
        where: { id, doctorId, status: 'CONFIRMED', acceptedAt: null },
        // An instant call starts when it is picked up, so the patient gets the full time.
        data: c.kind === 'INSTANT'
          ? { acceptedAt: now, startsAt: now, endsAt: new Date(now.getTime() + INSTANT_MINUTES * 60_000) }
          : { acceptedAt: now },
      });
      if (r.count === 0) throw conflict('NOT_PENDING', 'This consultation is not waiting for you any more');
      await notify(this.prisma, [{
        userId: c.customerId, kind: 'consultation.accepted', link: `/doctors/bookings/${id}`,
        title: c.kind === 'INSTANT' ? 'Your doctor is ready for you' : 'Your doctor confirmed your appointment',
      }]);
      // The booked slot becomes a call both sides are reminded to join (a Google Meet when the doctor connected Google).
      // Not awaited: Google can take a few seconds and the doctor should not wait on it.
      if (c.kind === 'SCHEDULED') void this.meetings.forAcceptedBooking(id);
      return { ok: true, reassigned: false };
    }
    if (c.kind === 'INSTANT') {
      // Back on the live board: any other suitable doctor can still take it.
      await this.desk.release(doctorId, id, actorId, reason);
      return { ok: true, reassigned: true };
    }
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.consultation.updateMany({
        where: { id, doctorId, status: 'CONFIRMED', acceptedAt: null },
        data: { status: 'CANCELLED', rejectedBy: { push: doctorId }, notes: reason ? `Declined: ${reason}` : 'Declined by the doctor' },
      });
      if (r.count === 0) throw conflict('NOT_PENDING', 'This consultation is not waiting for you any more');
      await tx.auditLog.create({ data: { actorId, action: 'consultation.decline', entity: 'Consultation', entityId: id, data: { reason } } });
      // The patient paid up front, so an admin must refund them.
      await tx.auditLog.create({ data: { actorId, action: 'payment.needs_refund', entity: 'Consultation', entityId: id } });
    });
    await notify(this.prisma, [{
      userId: c.customerId, kind: 'consultation.declined', link: `/doctors/bookings/${id}`,
      title: 'Your consultation could not go ahead', body: 'No doctor could take it. Your payment will be refunded.',
    }]);
    return { ok: true, reassigned: false };
  }

  /** Lapsed holds are released here as well as by the worker, so a slot frees up on time even if the worker lags. */
  releaseExpiredHolds(doctorId?: string) {
    return this.prisma.consultation.updateMany({
      where: { status: 'HOLD', holdExpiresAt: { lt: new Date() }, ...(doctorId ? { doctorId } : {}) },
      data: { status: 'CANCELLED' },
    });
  }

  async slots(doctorId: string, now = new Date()) {
    await this.releaseExpiredHolds(doctorId);
    const doctor = await this.prisma.doctor.findFirst({ where: { id: doctorId, isActive: true, onboardedAt: { not: null } }, include: { availability: true } });
    if (!doctor) throw notFound('Doctor not found');
    const taken = await this.prisma.consultation.findMany({
      where: { doctorId, startsAt: { gte: now }, status: { in: ['HOLD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'] } },
      select: { startsAt: true },
    });
    return consultationSlots(doctor.availability, now, BOOKING_DAYS, taken.map((t) => t.startsAt));
  }

  /**
   * Open slots for many doctors in three queries in all. The doctors list used to run three queries per
   * doctor, which made the page slow as the roster grew.
   */
  async slotsForMany(doctorIds: string[], now = new Date()) {
    if (!doctorIds.length) return new Map<string, ReturnType<typeof consultationSlots>>();
    await this.releaseExpiredHolds();
    const [availability, taken] = await Promise.all([
      this.prisma.availability.findMany({ where: { doctorId: { in: doctorIds } } }),
      this.prisma.consultation.findMany({
        where: { doctorId: { in: doctorIds }, startsAt: { gte: now }, status: { in: ['HOLD', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'] } },
        select: { doctorId: true, startsAt: true },
      }),
    ]);
    const out = new Map<string, ReturnType<typeof consultationSlots>>();
    for (const id of doctorIds) {
      out.set(id, consultationSlots(
        availability.filter((a) => a.doctorId === id), now, BOOKING_DAYS,
        taken.filter((t) => t.doctorId === id).map((t) => t.startsAt),
      ));
    }
    return out;
  }

  async book(customerId: string, phone: string, input: z.output<typeof bookConsultationSchema>, now = new Date()) {
    const startsAt = new Date(input.startsAt);
    const slots = await this.slots(input.doctorId, now);
    const slot = slots.find((s) => s.start.getTime() === startsAt.getTime());
    if (!slot) throw conflict('SLOT_TAKEN', 'That time was just taken. Please choose another.');
    const doctor = await this.prisma.doctor.findUniqueOrThrow({ where: { id: input.doctorId } });
    if (!doctor.channels.includes(input.channel)) throw badRequest('CHANNEL_UNAVAILABLE', 'This doctor does not offer that call type');
    const s = await this.settings.get();
    try {
      return await this.prisma.consultation.create({
        data: {
          code: shortCode('DC'), doctorId: doctor.id, customerId, startsAt: slot.start, endsAt: slot.end, channel: input.channel,
          feePoisha: doctor.feePoisha ?? s.doctorBookingFeePoisha, holdExpiresAt: new Date(now.getTime() + HOLD_MS),
          reason: input.reason, patientPhone: input.patientPhone ?? phone,
        },
      });
    } catch (err) {
      // The partial unique index is the final word when two people book the same slot at once.
      if ((err as { code?: string }).code === 'P2002' || String(err).includes('Consultation_active_slot_key')) {
        throw conflict('SLOT_TAKEN', 'That time was just taken. Please choose another.');
      }
      throw err;
    }
  }
}

@Controller()
export class ConsultationsController {
  constructor(
    private readonly service: ConsultationsService,
    private readonly sessions: SessionService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly desk: LiveDesk,
    private readonly ledger: DoctorLedger,
    private readonly storage: StorageService,
    private readonly meetings: MeetingsService,
  ) {}

  @Public()
  @Get('doctors')
  doctors() {
    return this.listed();
  }

  /** One doctor's public page. The star counts are public; what patients wrote is not. */
  @Public()
  @Get('doctors/:id')
  async doctor(@Param('id') id: string) {
    const [d] = await this.listed(id);
    if (!d) throw notFound('Doctor not found');
    const by = await this.prisma.consultation.groupBy({ by: ['rating'], where: { doctorId: d.id, ratedAt: { not: null } }, _count: { _all: true } });
    const count = new Map(by.map((r) => [r.rating, r._count._all]));
    return { ...d, stars: [1, 2, 3, 4, 5].map((n) => count.get(n) ?? 0) };
  }

  /** Doctors patients can see: finished onboarding, and neither the doctor nor their account is switched off. */
  private async listed(id?: string) {
    const rows = await this.prisma.doctor.findMany({
      where: { id, isActive: true, tier: 'SPECIALIST', onboardedAt: { not: null }, user: { isActive: true } },
      select: {
        id: true, specialty: true, bio: true, bmdcNo: true, feePoisha: true, channels: true,
        photoUrl: true, qualifications: true, experienceYears: true, workplace: true, languages: true, onboardedAt: true,
        user: { select: { name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    // "Next free" lets patients pick the soonest doctor without opening each one.
    const now = new Date();
    const ids = rows.map((d) => d.id);
    const [next, completed, rated] = await Promise.all([
      this.service.slotsForMany(ids, now),
      this.prisma.consultation.groupBy({ by: ['doctorId'], where: { doctorId: { in: ids }, status: 'COMPLETED' }, _count: { _all: true } }),
      this.prisma.consultation.groupBy({ by: ['doctorId'], where: { doctorId: { in: ids }, ratedAt: { not: null } }, _avg: { rating: true }, _count: { rating: true } }),
    ]);
    const seen = new Map(completed.map((c) => [c.doctorId, c._count._all]));
    const stars = new Map(rated.map((r) => [r.doctorId, { rating: r._avg.rating ? Math.round(r._avg.rating * 10) / 10 : null, ratings: r._count.rating }]));
    return rows.map(({ user, ...d }) => ({
      ...d,
      name: user.name,
      nextSlot: next.get(d.id)?.[0] ?? null,
      openSlots: next.get(d.id)?.length ?? 0,
      consultations: seen.get(d.id) ?? 0,
      rating: stars.get(d.id)?.rating ?? null,
      ratings: stars.get(d.id)?.ratings ?? 0,
    }));
  }

  /** Whether a doctor can take a call right now, and what it costs. */
  @Public()
  @Get('consultations/instant/status')
  async instantStatus(@Query('area') area?: string) {
    const [live, s] = await Promise.all([this.desk.liveDoctors(), this.settings.get()]);
    // How many live doctors suit the picked care area; nobody suitable means any live doctor will see it.
    const matching = area ? live.filter((d) => doctorSuits(d, area)).length : live.length;
    return {
      available: live.length > 0, doctorsOnDuty: live.length, matching,
      area: area ? careArea(area).key : null, specialty: area ? careArea(area).specialty : null,
      feePoisha: s.instantConsultFeePoisha, responseMinutes: s.instantResponseMinutes,
    };
  }

  @RequirePermission('consultation:book')
  @Post('consultations/instant')
  async instant(@CurrentUser() u: AuthUser, @Body(new ZodPipe(instantConsultSchema)) body: z.output<typeof instantConsultSchema>) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { id: true, phone: true, kioskOrgId: true } });
    return this.service.instant(user, body);
  }

  /** Where the camera's picture goes before the visit exists; kept with the person's own or their centre's files. */
  @RequirePermission('self:read')
  @Post('visit-photos/upload-url')
  async visitPhotoUrl(@CurrentUser() u: AuthUser, @Body(new ZodPipe(visitPhotoSchema)) body: z.output<typeof visitPhotoSchema>) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { kioskOrgId: true } });
    return this.storage.visitPhotoUploadUrl(user.kioskOrgId ?? u.id, body.contentType);
  }

  @Public()
  @Get('doctors/:id/slots')
  slots(@Param('id') id: string) {
    return this.service.slots(id);
  }

  @RequirePermission('consultation:book')
  @Post('consultations')
  async book(@CurrentUser() u: AuthUser, @Body(new ZodPipe(bookConsultationSchema)) body: z.output<typeof bookConsultationSchema>) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    return this.service.book(u.id, user.phone, body);
  }

  @RequirePermission('consultation:book')
  @Get('consultations')
  mine(@CurrentUser() u: AuthUser) {
    return this.prisma.consultation.findMany({
      where: { customerId: u.id, status: { not: 'CANCELLED' } },
      orderBy: { startsAt: 'desc' },
      take: 50,
      select: {
        id: true, code: true, startsAt: true, endsAt: true, status: true, kind: true, acceptedAt: true, channel: true, feePoisha: true,
        specialty: true, patientName: true, prescribedAt: true, rating: true, doctor: { select: { id: true, specialty: true, photoUrl: true, user: { select: { name: true } } } },
      },
    });
  }

  @RequirePermission('consultation:book')
  @Get('consultations/:id')
  async mineOne(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const c = await this.prisma.consultation.findFirst({
      where: { id, customerId: u.id },
      include: {
        doctor: { select: { specialty: true, photoUrl: true, whatsapp: true, bmdcNo: true, qualifications: true, workplace: true, user: { select: { name: true } } } },
        orders: { select: { id: true, code: true, status: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 5 },
        files: { where: { kind: 'RX' }, select: { id: true, key: true, name: true, contentType: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!c) throw notFound('Booking not found');
    // The call details are only revealed once the booking has been paid for.
    const paid = ['CONFIRMED', 'COMPLETED'].includes(c.status);
    // Our own audio call opens once the doctor has picked the patient up.
    const callOpen = c.status === 'CONFIRMED' && !!c.acceptedAt;
    // Calls the doctor scheduled (the visit itself or a follow-up); the next open one supplies the join link.
    const meetings = await this.meetings.forConsultation(c.id);
    const nextCall = meetings.find((m) => m.status === 'LIVE') ?? meetings.find((m) => m.status === 'SCHEDULED');
    // Only when the doctor chose an outside service such as Google Meet for it.
    const videoLink = (paid && nextCall?.joinUrl) || null;
    const s = await this.settings.get();
    // Until a doctor picks an instant request up, startsAt is when the patient started waiting.
    const waitingSince = c.kind === 'INSTANT' && c.status === 'CONFIRMED' && !c.acceptedAt ? c.startsAt : null;
    // The doctor's private notes and unfinished draft never reach the patient; a decline reason does.
    const { rejectedBy: _rejectedBy, files, notes, rxDraft: _rxDraft, photoKey, partnerInvoiceId: _invoice, ...pub } = c;
    const writtenAt = c.prescription ? (c.prescribedAt ?? c.updatedAt) : files[0]?.createdAt ?? null;
    // A handwritten prescription the doctor photographed. Links are short-lived; the page refetches them.
    const rxPhotos = await Promise.all(files.map(async (f) => ({ id: f.id, name: f.name, contentType: f.contentType, createdAt: f.createdAt, url: await this.storage.signedReadUrl(f.key) })));
    return {
      ...pub,
      notes: c.status === 'CANCELLED' ? notes : null,
      videoLink, callOpen,
      photoUrl: photoKey ? await this.storage.signedReadUrl(photoKey) : null,
      meetings,
      nextCall: nextCall ?? null,
      waitingSince,
      rxPhotos,
      areaLabel: c.specialty ? careArea(c.specialty).label : null,
      responseMinutes: s.instantResponseMinutes,
      rxValidUntil: writtenAt && c.status === 'COMPLETED' ? new Date(writtenAt.getTime() + RX_VALID_DAYS * 86_400_000) : null,
      doctor: c.doctor
        ? {
            name: c.doctor.user.name,
            specialty: c.doctor.specialty,
            bmdcNo: c.doctor.bmdcNo,
            qualifications: c.doctor.qualifications,
            workplace: c.doctor.workplace,
            photoUrl: c.doctor.photoUrl,
            whatsapp: paid && c.channel === 'WHATSAPP' ? c.doctor.whatsapp : null,
          }
        : null,
    };
  }

  /** The prescription as ready-to-add cart lines: matched catalogue medicine, course quantity, stock. */
  @RequirePermission('consultation:book')
  @Get('consultations/:id/rx-cart')
  async rxCartFor(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const c = await this.prisma.consultation.findFirst({ where: { id, customerId: u.id, status: 'COMPLETED' }, select: { prescription: true } });
    const rx = readRx(c?.prescription);
    if (!rx) throw notFound('No prescription on this consultation');
    return { items: await rxCart(this.prisma, rx) };
  }

  // ---- doctor portal: only their own bookings ----
  private async doctorFor(userId: string) {
    const d = await this.prisma.doctor.findUnique({ where: { userId }, include: { availability: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }, user: { select: { name: true, phone: true } } } });
    if (!d) throw notFound('Doctor profile not found');
    return d;
  }

  @RequirePermission('doctor:work')
  @Get('doctor/me')
  async doctorMe(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    const onDuty = await this.desk.isLive(d.id);
    return { ...d, onDuty };
  }

  /**
   * Any doctor can go live to take "see a doctor now" patients; the flag is refreshed while the portal is open.
   * The calls are our own audio calls, so nothing else has to be set up first.
   */
  @RequirePermission('doctor:work')
  @Put('doctor/duty')
  async setDuty(@CurrentUser() u: AuthUser, @Body(new ZodPipe(doctorDutySchema)) body: z.output<typeof doctorDutySchema>) {
    const d = await this.doctorFor(u.id);
    if (body.onDuty && !d.isActive) throw badRequest('INACTIVE', 'Your account is paused. Please contact the pharmacy.');
    if (body.onDuty && !d.onboardedAt) throw badRequest('PROFILE_INCOMPLETE', 'Finish your profile before going live');

    if (body.onDuty) await this.redis.set(doctorDutyKey(d.id), '1', 'EX', DUTY_TTL);
    else await this.redis.del(doctorDutyKey(d.id));
    return { onDuty: body.onDuty };
  }

  /** Paid consultations waiting for this doctor to accept or decline, oldest first. */
  @RequirePermission('doctor:work')
  @Get('doctor/queue')
  async doctorQueue(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    return this.queueFor(d.id);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/respond')
  async doctorRespond(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(consultationRespondSchema)) body: z.output<typeof consultationRespondSchema>) {
    const d = await this.doctorFor(u.id);
    return this.service.respond(d.id, id, body.accept, u.id, body.reason);
  }

  private async queueFor(doctorId: string) {
    const s = await this.settings.get();
    const rows = await this.prisma.consultation.findMany({
      where: { doctorId, status: 'CONFIRMED', acceptedAt: null },
      orderBy: [{ kind: 'desc' }, { startsAt: 'asc' }],
      take: 50,
      select: {
        id: true, code: true, kind: true, startsAt: true, endsAt: true, channel: true, reason: true, patientPhone: true, updatedAt: true,
        customerId: true, customer: { select: { name: true } },
      },
    });
    const now = Date.now();
    return rows.map(({ updatedAt, ...r }) => ({
      ...r,
      waitingSince: updatedAt,
      // An instant call must be picked up within the promised minutes; past that it is flagged to admins too.
      overdue: r.kind === 'INSTANT' && now - updatedAt.getTime() > s.instantResponseMinutes * 60_000,
    }));
  }

  @RequirePermission('doctor:work')
  @Get('doctor/summary')
  async doctorSummary(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    return this.summaryFor(d);
  }

  private async summaryFor(d: { id: string; availability: unknown[] }) {
    const now = new Date();
    // Days and months are Dhaka's, whatever time zone the server runs in.
    const dayStart = new Date(dhakaDayStart(now));
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const monthStart = dhakaMonthRange(dhakaMonthKey(now)).start;
    const [today, openToday, next, completedMonth, noShowMonth, patients, earned, pending, rated] = await Promise.all([
      this.prisma.consultation.count({ where: { doctorId: d.id, status: { in: ['CONFIRMED', 'COMPLETED', 'NO_SHOW'] }, startsAt: { gte: dayStart, lt: dayEnd } } }),
      this.prisma.consultation.count({ where: { doctorId: d.id, status: 'CONFIRMED', startsAt: { gte: dayStart, lt: dayEnd } } }),
      this.prisma.consultation.findFirst({
        where: { doctorId: d.id, status: 'CONFIRMED', endsAt: { gte: now } },
        orderBy: { startsAt: 'asc' },
        select: { id: true, code: true, startsAt: true, endsAt: true, channel: true, reason: true, patientPhone: true, customerId: true, customer: { select: { name: true } } },
      }),
      this.prisma.consultation.count({ where: { doctorId: d.id, status: 'COMPLETED', startsAt: { gte: monthStart } } }),
      this.prisma.consultation.count({ where: { doctorId: d.id, status: 'NO_SHOW', startsAt: { gte: monthStart } } }),
      this.prisma.consultation.groupBy({ by: ['customerId'], where: { doctorId: d.id, status: 'COMPLETED' } }),
      // What the doctor actually earns: their share as credited to their ledger, not the patient's fee.
      this.prisma.doctorLedgerEntry.aggregate({ where: { doctorId: d.id, type: 'EARNING', createdAt: { gte: monthStart } }, _sum: { amountPoisha: true } }),
      this.prisma.consultation.count({ where: { doctorId: d.id, status: 'CONFIRMED', acceptedAt: null } }),
      this.prisma.consultation.aggregate({ where: { doctorId: d.id, ratedAt: { not: null } }, _avg: { rating: true }, _count: { rating: true } }),
    ]);
    return {
      today, openToday, next, completedMonth, noShowMonth, patients: patients.length, pending,
      earnedMonthPoisha: earned._sum.amountPoisha ?? 0,
      hasAvailability: d.availability.length > 0,
      rating: rated._avg.rating ? Math.round(rated._avg.rating * 10) / 10 : null,
      ratings: rated._count.rating,
    };
  }

  @RequirePermission('doctor:work')
  @Get('doctor/bookings')
  async doctorBookings(@CurrentUser() u: AuthUser, @Query('scope') scope?: string) {
    const d = await this.doctorFor(u.id);
    return this.bookingsFor(d.id, scope);
  }

  /** One booking in the same shape as the list, for the floating note taker opened from anywhere in the portal. */
  @RequirePermission('doctor:work')
  @Get('doctor/bookings/:id')
  async doctorBooking(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    const [row] = await this.bookingsFor(d.id, undefined, id);
    if (!row) throw notFound('Booking not found');
    return row;
  }

  private bookingsFor(doctorId: string, scope?: string, id?: string) {
    const d = { id: doctorId };
    const now = new Date();
    const past = scope === 'past';
    return this.prisma.consultation.findMany({
      where: id
        ? { id, doctorId: d.id }
        : past
        ? { doctorId: d.id, OR: [{ status: { in: ['COMPLETED', 'NO_SHOW'] } }, { status: 'CONFIRMED', endsAt: { lt: new Date(now.getTime() - 6 * 3_600_000) } }] }
        : { doctorId: d.id, status: 'CONFIRMED', acceptedAt: { not: null }, endsAt: { gte: new Date(now.getTime() - 6 * 3_600_000) } },
      orderBy: { startsAt: past ? 'desc' : 'asc' },
      take: 100,
      select: {
        id: true, code: true, kind: true, acceptedAt: true, startsAt: true, endsAt: true, status: true, channel: true, reason: true, patientPhone: true,
        notes: true, prescription: true, customerId: true, customer: { select: { name: true } },
        specialty: true, triage: true, patientName: true, memberId: true, organization: { select: { name: true, code: true } },
        _count: { select: { files: { where: { kind: 'RX' } } } },
        meetings: {
          where: { status: { in: ['SCHEDULED', 'LIVE'] } }, orderBy: { startsAt: 'asc' }, take: 3,
          select: { id: true, title: true, startsAt: true, endsAt: true, status: true, joinUrl: true, provider: true },
        },
      },
    }).then((rows) => rows.map(({ _count, ...r }) => {
      const call = r.meetings.find((m) => m.status === 'LIVE') ?? r.meetings[0];
      return {
        ...r,
        rxPhotos: _count.files,
        areaLabel: r.specialty ? careArea(r.specialty).label : null,
        nextCall: call ? { ...call, own: this.meetings.isOwnCall(call.joinUrl) } : null,
      };
    }));
  }

  /** A doctor may only see the history of a patient who has booked them. */
  @RequirePermission('doctor:work')
  @Get('doctor/patients/:customerId')
  async patientHistory(@CurrentUser() u: AuthUser, @Param('customerId') customerId: string) {
    const d = await this.doctorFor(u.id);
    const visits = await this.prisma.consultation.findMany({
      where: { doctorId: d.id, customerId, status: { in: ['CONFIRMED', 'COMPLETED', 'NO_SHOW'] } },
      orderBy: { startsAt: 'desc' },
      take: 50,
      select: { id: true, code: true, startsAt: true, status: true, channel: true, reason: true, notes: true, prescription: true, patientPhone: true },
    });
    if (!visits.length) throw notFound('Patient not found');
    const patient = await this.prisma.user.findUnique({ where: { id: customerId }, select: { name: true, createdAt: true } });
    return { patient: { id: customerId, name: patient?.name ?? '', phone: visits[0]!.patientPhone, since: patient?.createdAt }, visits };
  }

  @RequirePermission('doctor:work')
  @Patch('doctor/bookings/:id')
  async doctorUpdate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(consultationStatusSchema)) body: z.output<typeof consultationStatusSchema>) {
    const d = await this.doctorFor(u.id);
    const now = new Date();
    const r = await this.prisma.consultation.updateMany({
      where: { id, doctorId: d.id, status: 'CONFIRMED', startsAt: { lte: new Date(now.getTime() + 15 * 60_000) } },
      data: {
        status: body.status, notes: body.notes,
        ...(body.status === 'COMPLETED' && body.prescription ? {
              prescription: body.prescription, prescribedAt: now,
              followUpAt: body.prescription.followUpDays ? new Date(now.getTime() + body.prescription.followUpDays * 86_400_000) : null,
            } : {}),
      },
    });
    if (r.count === 0) throw conflict('NOT_YET', 'This booking cannot be closed yet — it has not started, or it is already closed');
    // Closing the call means the doctor took it.
    await this.prisma.consultation.updateMany({ where: { id, acceptedAt: null }, data: { acceptedAt: now } });
    if (body.status === 'COMPLETED') {
      // A finished session is credited to the doctor's month at once; payouts gather these at month end.
      await this.ledger.credit(id);
      if (body.prescription) await this.distributeRx(id, d, body.prescription, now);
      else if (await this.prisma.consultationFile.count({ where: { consultationId: id, kind: 'RX' } })) {
        const c = await this.prisma.consultation.findUniqueOrThrow({ where: { id }, select: { customerId: true } });
        await notify(this.prisma, [{
          userId: c.customerId, kind: 'rx.issued', link: `/doctors/bookings/${id}`,
          title: 'Your prescription is ready', body: `${d.user.name} uploaded your prescription.`,
        }]);
      }
    }
    return { ok: true };
  }

  /** A finished prescription goes to the patient, the doctor and the pharmacy's admins: inbox for all, email where known. */
  private async distributeRx(id: string, d: { userId: string; bmdcNo: string; user: { name: string } }, rx: NonNullable<z.output<typeof consultationStatusSchema>['prescription']>, at: Date) {
    const c = await this.prisma.consultation.findUniqueOrThrow({ where: { id }, select: { code: true, customerId: true, patientName: true, customer: { select: { name: true, email: true } } } });
    const admins = await activeAdminIds(this.prisma);
    const doctorEmail = (await this.prisma.user.findUnique({ where: { id: d.userId }, select: { email: true } }))?.email;
    const title = `Prescription ${c.code}`;
    // At a kiosk the account belongs to the medical centre; the student seen is named on the booking.
    const patient = c.patientName || c.customer.name || 'Patient';
    const body = `From ${d.user.name} for ${patient}, ${rx.items.length} medicine${rx.items.length === 1 ? '' : 's'}`;
    await notify(this.prisma, [
      { userId: c.customerId, kind: 'rx.issued', title: 'Your prescription is ready', body: `From ${d.user.name}. You can order the medicines straight from it.`, link: `/doctors/bookings/${id}` },
      { userId: d.userId, kind: 'rx.copy', title, body, link: `/doctor/bookings?id=${id}` },
      ...admins.map((a) => ({ userId: a.id, kind: 'rx.copy', title, body, link: `/admin/prescriptions?id=${id}` })),
    ]);
    const text = rxText(rx, { code: c.code, patient, doctor: d.user.name, bmdcNo: d.bmdcNo, at });
    await emailRx(this.mail, [c.customer.email ?? '', doctorEmail ?? '', ...admins.map((a) => a.email ?? '')], `BarakaBari ${title}`, text);
  }

  @RequirePermission('doctor:work')
  @Put('doctor/availability')
  async setAvailability(@CurrentUser() u: AuthUser, @Body(new ZodPipe(availabilitySchema)) body: z.output<typeof availabilitySchema>) {
    const d = await this.doctorFor(u.id);
    // Specialists keep a 2-4 hour block for patients on each day they consult; duty interns are on call instead.
    if (d.tier === 'SPECIALIST') {
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      for (const [weekday, mins] of dailyMinutes(body.windows)) {
        if (mins < SPECIALIST_DAILY_MINUTES.min || mins > SPECIALIST_DAILY_MINUTES.max) {
          throw badRequest('DAILY_HOURS', `${days[weekday]}: keep between 2 and 4 hours a day for patients (now ${Math.round((mins / 60) * 10) / 10} h)`);
        }
      }
    }
    const byDay = new Map<number, { s: number; e: number }[]>();
    for (const w of body.windows) {
      const list = byDay.get(w.weekday) ?? [];
      if (list.some((x) => w.startMinute < x.e && x.s < w.endMinute)) throw badRequest('OVERLAP', 'Two of your hours overlap on the same day');
      list.push({ s: w.startMinute, e: w.endMinute });
      byDay.set(w.weekday, list);
    }
    await this.prisma.$transaction([
      this.prisma.availability.deleteMany({ where: { doctorId: d.id } }),
      this.prisma.availability.createMany({ data: body.windows.map((w) => ({ ...w, doctorId: d.id })) }),
    ]);
    return { ok: true };
  }

  @RequirePermission('doctor:work')
  @Put('doctor/profile')
  async setProfile(@CurrentUser() u: AuthUser, @Body(new ZodPipe(doctorProfileSchema)) body: z.output<typeof doctorProfileSchema>) {
    const d = await this.doctorFor(u.id);

    if (d.onboardedAt && d.channels.includes('WHATSAPP') && !body.whatsapp) throw badRequest('WHATSAPP_REQUIRED', 'You take WhatsApp calls, so add a WhatsApp number');
    // Once live, a doctor must keep the basics a patient chooses by.
    if (d.onboardedAt && body.qualifications !== undefined && !body.qualifications) throw badRequest('QUALIFICATIONS_REQUIRED', 'Patients need to see your qualifications');
    const languages = body.languages ? [...new Set(body.languages)] : undefined;
    await this.prisma.$transaction([
      this.prisma.doctor.update({
        where: { id: d.id },
        data: {
          bio: body.bio, meetLink: body.meetLink || null, whatsapp: body.whatsapp || null,
          ...(body.photoUrl !== undefined ? { photoUrl: body.photoUrl } : {}),
          ...(body.qualifications !== undefined ? { qualifications: body.qualifications } : {}),
          ...(body.experienceYears !== undefined ? { experienceYears: body.experienceYears } : {}),
          ...(body.workplace !== undefined ? { workplace: body.workplace } : {}),
          ...(languages ? { languages } : {}),
        },
      }),
      ...(body.name ? [this.prisma.user.update({ where: { id: u.id }, data: { name: body.name } })] : []),
    ]);
    return { ok: true };
  }

  // ---- admin: onboarding and staff ----
  @RequirePermission('staff:manage')
  @Get('admin/doctors')
  adminDoctors() {
    return this.prisma.doctor.findMany({
      include: {
        user: { select: { name: true, phone: true, email: true, isActive: true } },
        availability: { select: { id: true } },
        _count: { select: { consultations: { where: { status: 'COMPLETED' } } } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** How many doctors a patient could see now: interns on duty, specialists consulting today. */
  @RequirePermission('consultation:manage')
  @Get('admin/doctors/available')
  async availableDoctors() {
    const now = new Date();
    const weekday = new Date(dhakaDayStart(now) + 6 * 3_600_000).getUTCDay();
    const [live, specialists, overdue, waiting] = await Promise.all([
      this.desk.liveDoctors(),
      this.prisma.doctor.findMany({
        where: { tier: 'SPECIALIST', isActive: true, onboardedAt: { not: null }, user: { isActive: true }, availability: { some: { weekday } } },
        select: { id: true, specialty: true, user: { select: { name: true } } },
      }),
      this.overdueInstant(),
      this.prisma.consultation.count({ where: { kind: 'INSTANT', status: 'CONFIRMED', doctorId: null } }),
    ]);
    return {
      // Kept under the old name for older admin builds: every doctor live for instant calls, not only interns.
      onDutyInterns: live.length, liveDoctors: live.length, waitingRequests: waiting,
      specialistsToday: specialists.length, total: live.length + specialists.length, specialists, overdueInstant: overdue,
    };
  }

  /** Instant requests waiting longer than promised, whether still on the board or with a doctor who has not opened it. */
  private async overdueInstant() {
    const s = await this.settings.get();
    const rows = await this.prisma.consultation.findMany({
      where: { kind: 'INSTANT', status: 'CONFIRMED', acceptedAt: null, startsAt: { lt: new Date(Date.now() - s.instantResponseMinutes * 60_000) } },
      select: { id: true, code: true, startsAt: true, specialty: true, organization: { select: { name: true } }, doctor: { select: { user: { select: { name: true } } } } },
      orderBy: { startsAt: 'asc' },
      take: 50,
    });
    return rows.map(({ startsAt, ...r }) => ({ ...r, updatedAt: startsAt, waitingSince: startsAt, areaLabel: careArea(r.specialty).label }));
  }

  /** Admins see a doctor's portal exactly as the doctor does, read-only. */
  @RequirePermission('consultation:manage')
  @Get('admin/doctors/:id/portal')
  async doctorPortal(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('scope') scope?: string) {
    const d = await this.prisma.doctor.findUnique({ where: { id }, include: { availability: { orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }, user: { select: { name: true, phone: true } } } });
    if (!d) throw notFound('Doctor not found');
    // Patient details and prescriptions are health data: every view is recorded.
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'doctor.portal.view', entity: 'Doctor', entityId: id } });
    const [summary, queue, bookings, onDuty] = await Promise.all([
      this.summaryFor(d), this.queueFor(d.id), this.bookingsFor(d.id, scope), this.desk.isLive(d.id),
    ]);
    return { doctor: { ...d, onDuty }, summary, queue, bookings };
  }

  /** Every prescription written, newest first, for the pharmacy's copy. */
  @RequirePermission('prescription:read')
  @Get('admin/prescriptions')
  async adminPrescriptions(@CurrentUser() actor: AuthUser, @Query('page') page?: string) {
    const p = Math.max(0, Number(page) || 0);
    // Prescriptions are health records: every look is recorded, like prescription photo views.
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'prescription.list.view', entity: 'Consultation', data: { page: p } } });
    return this.prisma.consultation.findMany({
      where: { status: 'COMPLETED', prescribedAt: { not: null } },
      orderBy: { prescribedAt: 'desc' },
      skip: p * 50,
      take: 50,
      select: {
        id: true, code: true, kind: true, prescribedAt: true, startsAt: true, prescription: true, patientPhone: true,
        customer: { select: { name: true } }, doctor: { select: { bmdcNo: true, specialty: true, user: { select: { name: true } } } },
      },
    });
  }

  @RequirePermission('staff:manage')
  @Patch('admin/doctors/:id/active')
  async setDoctorActive(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(staffActiveSchema)) body: z.output<typeof staffActiveSchema>) {
    const r = await this.prisma.doctor.updateMany({ where: { id }, data: { isActive: body.isActive } });
    if (r.count === 0) throw notFound('Doctor not found');
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'doctor.active', entity: 'Doctor', entityId: id, data: { isActive: body.isActive } } });
    return { ok: true };
  }
  @RequirePermission('staff:manage')
  @Post('admin/doctors')
  async onboard(@CurrentUser() actor: AuthUser, @Body(new ZodPipe(doctorSchema)) body: z.output<typeof doctorSchema>) {
    const existing = await this.prisma.user.findUnique({ where: { phone: body.phone } });
    if (existing && existing.role !== 'CUSTOMER') throw conflict('PHONE_IN_USE', 'This phone number already belongs to a staff account');
    if (await this.prisma.doctor.findUnique({ where: { bmdcNo: body.bmdcNo } })) throw conflict('BMDC_IN_USE', 'This BMDC number is already registered');
    const { phone, name, ...profile } = body;
    const doctor = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({ where: { phone }, update: { role: 'DOCTOR', name }, create: { phone, name, role: 'DOCTOR' } });
      const d = await tx.doctor.create({ data: { ...profile, userId: user.id, onboardedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: actor.id, action: 'doctor.onboard', entity: 'Doctor', entityId: d.id } });
      return d;
    });
    // Any session from before the role change carries the old role, so it must go.
    await this.sessions.revokeAllForUser(doctor.userId);
    return doctor;
  }

  @RequirePermission('staff:manage')
  @Get('admin/staff')
  staff(@Query('role') role?: string) {
    const roles = role === 'RIDER' || role === 'ADMIN' || role === 'DOCTOR' ? [role] : ['RIDER', 'ADMIN', 'DOCTOR'];
    return this.prisma.user.findMany({
      where: { role: { in: roles as ('RIDER' | 'ADMIN' | 'DOCTOR')[] } }, orderBy: { name: 'asc' },
      select: { id: true, phone: true, name: true, role: true, isActive: true, totpEnabled: true },
    });
  }

  @RequirePermission('staff:manage')
  @Post('admin/staff')
  async addStaff(@CurrentUser() actor: AuthUser, @Body(new ZodPipe(staffSchema)) body: z.output<typeof staffSchema>) {
    const existing = await this.prisma.user.findUnique({ where: { phone: body.phone } });
    if (existing && existing.role !== 'CUSTOMER') throw conflict('PHONE_IN_USE', 'This phone number already belongs to a staff account');
    const user = await this.prisma.user.upsert({ where: { phone: body.phone }, update: { role: body.role, name: body.name }, create: body });
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'staff.add', entity: 'User', entityId: user.id, data: { role: body.role } } });
    await this.sessions.revokeAllForUser(user.id);
    return { id: user.id, phone: user.phone, name: user.name, role: user.role };
  }

  @RequirePermission('staff:manage')
  @Patch('admin/staff/:id/active')
  async setActive(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() body: { isActive?: unknown }) {
    if (id === actor.id) throw badRequest('SELF_DISABLE', 'You cannot disable your own account');
    if (typeof body.isActive !== 'boolean') throw badRequest('VALIDATION', 'isActive must be true or false');
    const r = await this.prisma.user.updateMany({ where: { id, role: { not: 'CUSTOMER' } }, data: { isActive: body.isActive } });
    if (r.count === 0) throw notFound('Staff member not found');
    if (!body.isActive) await this.sessions.revokeAllForUser(id);
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'staff.active', entity: 'User', entityId: id, data: { isActive: body.isActive } } });
    return { ok: true };
  }

  @RequirePermission('consultation:manage')
  @Get('admin/consultations')
  async adminConsultations() {
    const rows = await this.prisma.consultation.findMany({
      // Cancelled bookings stay listed while their money is still with us, so they can be refunded.
      where: { OR: [{ status: { not: 'CANCELLED' } }, { payments: { some: { status: 'PAID' } } }] },
      orderBy: { startsAt: 'desc' },
      take: 100,
      select: {
        id: true, code: true, startsAt: true, status: true, kind: true, acceptedAt: true, channel: true, feePoisha: true,
        cancelledBy: true, cancelReason: true, rating: true, review: true, specialty: true, patientName: true,
        organization: { select: { name: true, code: true } },
        customer: { select: { name: true, phone: true } }, doctor: { select: { user: { select: { name: true } } } },
        payments: { where: { status: { in: ['PAID', 'REFUNDED'] } }, select: { id: true, status: true, trxId: true } },
      },
    });
    return rows.map((r) => ({ ...r, refundDue: r.status === 'CANCELLED' && r.payments.some((p) => p.status === 'PAID') }));
  }
}

@Module({
  imports: [SettingsModule, StorageModule, LiveDeskModule, MeetingsModule],
  controllers: [ConsultationsController, DoctorOnboardingController, LiveController, PartnerController, PracticeController],
  providers: [ConsultationsService, MailService, PartnerTeam, RxReader],
  exports: [ConsultationsService, LiveDeskModule, MeetingsModule],
})
export class ConsultationsModule {}
