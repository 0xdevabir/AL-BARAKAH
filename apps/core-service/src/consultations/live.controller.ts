import { randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  kioskAccountSchema, ledgerAdjustSchema, organizationSchema, payoutPaySchema, rxPhotoConfirmSchema, rxPhotoUploadSchema,
} from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { careArea, dhakaMonthKey, dhakaMonthRange, previousMonthKey } from '@albarakah/domain';
import {
  type AuthUser, badRequest, conflict, CurrentUser, notFound, PRISMA, REDIS, RequirePermission, SessionService, ZodPipe,
} from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { notify } from '../notifications/notify.js';
import { StorageService } from '../storage/storage.module.js';
import { DoctorLedger, DOCTORS_LIVE_CHANNEL, LiveDesk } from './live-desk.module.js';

/** A handwritten prescription is usually one or two pages; a few spare for retakes. */
const MAX_RX_PHOTOS = 6;
/** A doctor may still add or fix a prescription photo this long after closing the session. */
const RX_EDIT_HOURS = 48;

const monthParam = (m?: string) => (m && /^\d{4}-\d{2}$/.test(m) ? m : dhakaMonthKey(new Date()));
const releaseSchema = z.object({ reason: z.string().trim().max(200).optional() });
const draftSchema = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional() });

/**
 * The live desk around "see a doctor now": doctors' live board and earnings, handwritten prescription photos,
 * partner kiosks (such as a university medical centre) and their monthly billing, and doctor payouts.
 */
@Controller()
export class LiveController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly desk: LiveDesk,
    private readonly ledger: DoctorLedger,
    private readonly storage: StorageService,
    private readonly sessions: SessionService,
  ) {}

  private async doctorFor(userId: string) {
    const d = await this.prisma.doctor.findUnique({
      where: { userId },
      select: { id: true, userId: true, specialty: true, tier: true, meetLink: true, isActive: true, onboardedAt: true, user: { select: { name: true } } },
    });
    if (!d) throw notFound('Doctor profile not found');
    return d;
  }

  // ---- doctor: the live board ----------------------------------------------------------------

  /** A one-minute ticket to open the live board's event stream (orders/events/stream). */
  @RequirePermission('doctor:work')
  @Post('doctor/live/ticket')
  async liveTicket(@CurrentUser() u: AuthUser) {
    await this.doctorFor(u.id);
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(`sse:${ticket}`, DOCTORS_LIVE_CHANNEL, 'EX', 60);
    return { ticket };
  }

  /** Patients waiting for a doctor that this doctor may pick up, oldest first. */
  @RequirePermission('doctor:work')
  @Get('doctor/requests')
  async requests(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    const [live, requests] = await Promise.all([this.desk.isLive(d.id), this.desk.openFor(d)]);
    return { live, requests };
  }

  @RequirePermission('doctor:work')
  @Post('doctor/requests/:id/claim')
  async claim(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    if (!d.isActive || !d.onboardedAt) throw conflict('NOT_ACTIVE', 'Your profile is not active for live calls');
    if (!d.meetLink) throw badRequest('MEET_REQUIRED', 'Add your Google Meet link in your profile before picking up patients');
    return this.desk.claim(d, id);
  }

  /** Hands a picked-up call back to the board, e.g. the patient needs a different kind of doctor. */
  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/release')
  async release(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(releaseSchema)) body: z.output<typeof releaseSchema>) {
    const d = await this.doctorFor(u.id);
    return this.desk.release(d.id, id, u.id, body.reason);
  }

  @RequirePermission('doctor:work')
  @Get('doctor/earnings')
  async earnings(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    return this.ledger.statement(d.id);
  }

  // ---- doctor: photo of a handwritten prescription -------------------------------------------

  private async rxBooking(doctorId: string, id: string) {
    const c = await this.prisma.consultation.findFirst({ where: { id, doctorId }, select: { id: true, status: true, updatedAt: true } });
    if (!c) throw notFound('Booking not found');
    const open = c.status === 'CONFIRMED' || (c.status === 'COMPLETED' && Date.now() - c.updatedAt.getTime() < RX_EDIT_HOURS * 3_600_000);
    if (!open) throw conflict('BOOKING_CLOSED', 'This session is closed; prescriptions can no longer be changed');
    return c;
  }

  private async rxPhotoList(consultationId: string) {
    const files = await this.prisma.consultationFile.findMany({
      where: { consultationId, kind: 'RX' }, orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, contentType: true, createdAt: true, key: true },
    });
    return Promise.all(files.map(async ({ key, ...f }) => ({ ...f, url: await this.storage.signedReadUrl(key) })));
  }

  @RequirePermission('doctor:work')
  @Get('doctor/bookings/:id/rx-photos')
  async rxPhotos(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    if (!(await this.prisma.consultation.count({ where: { id, doctorId: d.id } }))) throw notFound('Booking not found');
    return this.rxPhotoList(id);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/rx-photos/upload-url')
  async rxPhotoUploadUrl(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rxPhotoUploadSchema)) body: z.output<typeof rxPhotoUploadSchema>) {
    const d = await this.doctorFor(u.id);
    await this.rxBooking(d.id, id);
    if ((await this.prisma.consultationFile.count({ where: { consultationId: id, kind: 'RX' } })) >= MAX_RX_PHOTOS) {
      throw conflict('TOO_MANY_FILES', `Up to ${MAX_RX_PHOTOS} prescription pages`);
    }
    return this.storage.consultationFileUploadUrl(id, body.contentType);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/rx-photos')
  async rxPhotoConfirm(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rxPhotoConfirmSchema)) body: z.output<typeof rxPhotoConfirmSchema>) {
    const d = await this.doctorFor(u.id);
    const c = await this.rxBooking(d.id, id);
    // Only keys minted for this booking are accepted, so nobody can attach another patient's file.
    if (!body.key.startsWith(`consult/${id}/`) || body.key.includes('..')) throw badRequest('INVALID_FILE', 'Upload the photo again');
    const count = await this.prisma.consultationFile.count({ where: { consultationId: id, kind: 'RX' } });
    if (count >= MAX_RX_PHOTOS) throw conflict('TOO_MANY_FILES', `Up to ${MAX_RX_PHOTOS} prescription pages`);
    await this.prisma.consultationFile.upsert({
      where: { key: body.key }, update: {},
      create: { consultationId: id, uploadedById: u.id, key: body.key, kind: 'RX', name: `Prescription page ${count + 1}`, contentType: body.contentType },
    });
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'rx.photo.add', entity: 'Consultation', entityId: id } });
    // Added after the session was closed: tell the patient now, since closing could not.
    if (c.status === 'COMPLETED') {
      const b = await this.prisma.consultation.findUniqueOrThrow({ where: { id }, select: { customerId: true } });
      await notify(this.prisma, [{
        userId: b.customerId, kind: 'rx.issued', title: 'Your prescription is ready', body: `${d.user.name} uploaded your prescription.`, link: `/doctors/bookings/${id}`,
      }]);
    }
    return this.rxPhotoList(id);
  }

  @RequirePermission('doctor:work')
  @Delete('doctor/bookings/:id/rx-photos/:fileId')
  async rxPhotoDelete(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('fileId') fileId: string) {
    const d = await this.doctorFor(u.id);
    await this.rxBooking(d.id, id);
    const f = await this.prisma.consultationFile.findFirst({ where: { id: fileId, consultationId: id, kind: 'RX' } });
    if (!f) throw notFound('Photo not found');
    await this.prisma.consultationFile.delete({ where: { id: f.id } });
    await this.storage.remove(f.key);
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'rx.photo.remove', entity: 'Consultation', entityId: id } });
    return this.rxPhotoList(id);
  }

  // ---- kiosk: a partner's always-on booth -----------------------------------------------------

  /** Whether this account is a partner kiosk; the store switches to kiosk mode when it is. */
  @RequirePermission('consultation:book')
  @Get('kiosk/me')
  async kioskMe(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUnique({
      where: { id: u.id },
      select: { kioskOrg: { select: { id: true, name: true, code: true, isActive: true } } },
    });
    return { kiosk: user?.kioskOrg ?? null };
  }

  /** Today's sessions at this kiosk, so the desk can see who is waiting and who has been seen. */
  @RequirePermission('consultation:book')
  @Get('kiosk/sessions')
  async kioskSessions(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id: u.id }, select: { kioskOrgId: true } });
    if (!user?.kioskOrgId) throw notFound('This account is not a kiosk');
    const rows = await this.prisma.consultation.findMany({
      where: { organizationId: user.kioskOrgId, createdAt: { gte: new Date(Date.now() - 24 * 3_600_000) } },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, code: true, status: true, createdAt: true, startsAt: true, acceptedAt: true, specialty: true, patientName: true, memberId: true,
        doctor: { select: { user: { select: { name: true } } } },
      },
    });
    return rows.map((r) => ({ ...r, areaLabel: careArea(r.specialty).label, doctor: r.doctor?.user.name ?? null }));
  }

  // ---- admin: partner organisations and their kiosks ----------------------------------------

  @RequirePermission('staff:manage')
  @Get('admin/organizations')
  async organizations() {
    const { start, end } = dhakaMonthRange(dhakaMonthKey(new Date()));
    const [orgs, sessions] = await Promise.all([
      this.prisma.organization.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { kiosks: true } } } }),
      this.prisma.consultation.groupBy({
        by: ['organizationId'],
        where: { organizationId: { not: null }, status: 'COMPLETED', startsAt: { gte: start, lt: end } },
        _count: { _all: true }, _sum: { feePoisha: true },
      }),
    ]);
    const month = new Map(sessions.map((s) => [s.organizationId, { sessions: s._count._all, amountPoisha: s._sum.feePoisha ?? 0 }]));
    return orgs.map(({ _count, ...o }) => ({ ...o, kiosks: _count.kiosks, thisMonth: month.get(o.id) ?? { sessions: 0, amountPoisha: 0 } }));
  }

  @RequirePermission('staff:manage')
  @Get('admin/organizations/:id')
  async organization(@Param('id') id: string) {
    const o = await this.prisma.organization.findUnique({
      where: { id },
      include: { kiosks: { select: { id: true, name: true, phone: true, isActive: true, createdAt: true }, orderBy: { createdAt: 'asc' } } },
    });
    if (!o) throw notFound('Organisation not found');
    return o;
  }

  @RequirePermission('staff:manage')
  @Post('admin/organizations')
  async createOrganization(@CurrentUser() actor: AuthUser, @Body(new ZodPipe(organizationSchema)) body: z.output<typeof organizationSchema>) {
    if (await this.prisma.organization.findUnique({ where: { code: body.code } })) throw conflict('CODE_IN_USE', 'Another organisation already uses this code');
    const o = await this.prisma.organization.create({ data: body });
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.create', entity: 'Organization', entityId: o.id } });
    return o;
  }

  @RequirePermission('staff:manage')
  @Patch('admin/organizations/:id')
  async updateOrganization(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(organizationSchema)) body: z.output<typeof organizationSchema>) {
    const clash = await this.prisma.organization.findFirst({ where: { code: body.code, id: { not: id } } });
    if (clash) throw conflict('CODE_IN_USE', 'Another organisation already uses this code');
    const r = await this.prisma.organization.updateMany({ where: { id }, data: body });
    if (r.count === 0) throw notFound('Organisation not found');
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.update', entity: 'Organization', entityId: id, data: { isActive: body.isActive, ratePoisha: body.ratePoisha } } });
    return this.organization(id);
  }

  /**
   * Makes a phone's account a kiosk of this organisation. A kiosk is a patient account whose bookings go on
   * the organisation's monthly bill instead of bKash; staff accounts cannot be turned into one.
   */
  @RequirePermission('staff:manage')
  @Post('admin/organizations/:id/kiosks')
  async addKiosk(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(kioskAccountSchema)) body: z.output<typeof kioskAccountSchema>) {
    if (!(await this.prisma.organization.count({ where: { id } }))) throw notFound('Organisation not found');
    const existing = await this.prisma.user.findUnique({ where: { phone: body.phone } });
    if (existing && existing.role !== 'CUSTOMER') throw conflict('PHONE_IN_USE', 'This phone number belongs to a staff account');
    if (existing?.kioskOrgId && existing.kioskOrgId !== id) throw conflict('KIOSK_ELSEWHERE', 'This phone is already a kiosk of another organisation');
    const user = await this.prisma.user.upsert({
      where: { phone: body.phone },
      update: { kioskOrgId: id, name: body.name },
      create: { phone: body.phone, name: body.name, role: 'CUSTOMER', kioskOrgId: id },
    });
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.kiosk.add', entity: 'Organization', entityId: id, data: { userId: user.id } } });
    // The kiosk flag is read fresh on every booking, but the store caches kiosk mode per session.
    await this.sessions.revokeAllForUser(user.id);
    return this.organization(id);
  }

  @RequirePermission('staff:manage')
  @Delete('admin/organizations/:id/kiosks/:userId')
  async removeKiosk(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('userId') userId: string) {
    const r = await this.prisma.user.updateMany({ where: { id: userId, kioskOrgId: id }, data: { kioskOrgId: null } });
    if (r.count === 0) throw notFound('Kiosk not found');
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.kiosk.remove', entity: 'Organization', entityId: id, data: { userId } } });
    await this.sessions.revokeAllForUser(userId);
    return this.organization(id);
  }

  /** A month's bill for a partner: every session from its kiosks, and what is owed for the completed ones. */
  @RequirePermission('staff:manage')
  @Get('admin/organizations/:id/billing')
  async billing(@Param('id') id: string, @Query('month') month?: string) {
    const o = await this.prisma.organization.findUnique({ where: { id } });
    if (!o) throw notFound('Organisation not found');
    const m = monthParam(month);
    const { start, end } = dhakaMonthRange(m);
    const rows = await this.prisma.consultation.findMany({
      where: { organizationId: id, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true, code: true, status: true, createdAt: true, acceptedAt: true, feePoisha: true, specialty: true, patientName: true, memberId: true,
        doctor: { select: { user: { select: { name: true } } } },
      },
    });
    const completed = rows.filter((r) => r.status === 'COMPLETED');
    const byArea = new Map<string, number>();
    for (const r of completed) byArea.set(careArea(r.specialty).label, (byArea.get(careArea(r.specialty).label) ?? 0) + 1);
    return {
      organization: o, month: m, previousMonth: previousMonthKey(m),
      totals: {
        requests: rows.length,
        completed: completed.length,
        noShow: rows.filter((r) => r.status === 'NO_SHOW').length,
        cancelled: rows.filter((r) => r.status === 'CANCELLED').length,
        // Only sessions a doctor completed are billed.
        amountPoisha: completed.reduce((s, r) => s + r.feePoisha, 0),
        uniqueStudents: new Set(completed.map((r) => r.memberId || r.patientName || r.id)).size,
      },
      byArea: [...byArea].map(([label, sessions]) => ({ label, sessions })).sort((a, b) => b.sessions - a.sessions),
      sessions: rows.map((r) => ({ ...r, areaLabel: careArea(r.specialty).label, doctor: r.doctor?.user.name ?? null })),
    };
  }

  // ---- admin: doctor payouts --------------------------------------------------------------------

  @RequirePermission('ledger:manage')
  @Get('admin/payouts')
  async payouts(@Query('month') month?: string) {
    const m = month && /^\d{4}-\d{2}$/.test(month) ? month : previousMonthKey(dhakaMonthKey(new Date()));
    const [payouts, unpaid] = await Promise.all([
      this.prisma.doctorPayout.findMany({
        where: { month: m }, orderBy: [{ status: 'asc' }, { amountPoisha: 'desc' }],
        include: { doctor: { select: { id: true, specialty: true, user: { select: { name: true, phone: true } } } } },
      }),
      this.prisma.doctorLedgerEntry.groupBy({ by: ['doctorId'], where: { payoutId: null, type: { in: ['EARNING', 'ADJUSTMENT'] } }, _sum: { amountPoisha: true } }),
    ]);
    const unpaidTotal = unpaid.reduce((s, u) => s + (u._sum.amountPoisha ?? 0), 0);
    return {
      month: m,
      payouts: payouts.map(({ doctor, ...p }) => ({ ...p, doctor: { id: doctor.id, specialty: doctor.specialty, name: doctor.user.name, phone: doctor.user.phone } })),
      totals: {
        pendingPoisha: payouts.filter((p) => p.status === 'PENDING').reduce((s, p) => s + p.amountPoisha, 0),
        paidPoisha: payouts.filter((p) => p.status === 'PAID').reduce((s, p) => s + p.amountPoisha, 0),
        // Credits not yet gathered into any payout (this month so far, or late ones).
        unpaidPoisha: unpaidTotal,
      },
    };
  }

  /** Gathers unpaid credits into payouts now, without waiting for the month-end job. */
  @RequirePermission('ledger:manage')
  @Post('admin/payouts/draft')
  async draft(@CurrentUser() actor: AuthUser, @Body(new ZodPipe(draftSchema)) body: z.output<typeof draftSchema>) {
    const month = body.month ?? previousMonthKey(dhakaMonthKey(new Date()));
    if (month >= dhakaMonthKey(new Date())) throw badRequest('MONTH_OPEN', 'Payouts can only be drafted for a month that has ended');
    await this.ledger.backfill();
    const drafted = await this.ledger.draftPayouts(month);
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'doctor.payout.draft', entity: 'DoctorPayout', data: { month, drafted } } });
    return { month, drafted };
  }

  @RequirePermission('ledger:manage')
  @Post('admin/payouts/:id/pay')
  pay(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(payoutPaySchema)) body: z.output<typeof payoutPaySchema>) {
    return this.ledger.markPaid(id, actor.id, body.method, body.reference);
  }

  @RequirePermission('ledger:manage')
  @Get('admin/doctors/:id/ledger')
  async doctorLedger(@Param('id') id: string) {
    const d = await this.prisma.doctor.findUnique({ where: { id }, select: { id: true, specialty: true, user: { select: { name: true } } } });
    if (!d) throw notFound('Doctor not found');
    return { doctor: { id: d.id, specialty: d.specialty, name: d.user.name }, ...(await this.ledger.statement(id)) };
  }

  @RequirePermission('ledger:manage')
  @Post('admin/doctors/:id/ledger/adjust')
  adjust(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(ledgerAdjustSchema)) body: z.output<typeof ledgerAdjustSchema>) {
    return this.ledger.adjust(id, actor.id, body.amountPoisha, body.note);
  }
}
