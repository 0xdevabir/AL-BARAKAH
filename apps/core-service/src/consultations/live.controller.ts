import { randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  kioskAccountSchema, kioskDeviceSchema, ledgerAdjustSchema, organizationCreateSchema, organizationFullSchema, payoutPaySchema, productImageUploadSchema, rxPhotoConfirmSchema, rxPhotoUploadSchema, rxReadSchema,
} from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { careArea, dhakaMonthKey, dhakaMonthRange, previousMonthKey } from '@albarakah/domain';
import {
  type AuthUser, badRequest, conflict, CurrentUser, notFound, PRISMA, REDIS, RequirePermission, ZodPipe,
} from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { notify } from '../notifications/notify.js';
import { StorageService } from '../storage/storage.module.js';
import { DoctorLedger, DOCTORS_LIVE_CHANNEL, LiveDesk } from './live-desk.module.js';
import { PartnerBilling } from './partner-billing.js';
import { PartnerTeam } from './partner-team.js';
import { RxReader } from './rx-reader.js';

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
    private readonly team: PartnerTeam,
    private readonly partnerBilling: PartnerBilling,
    private readonly reader: RxReader,
  ) {}

  private async doctorFor(userId: string) {
    const d = await this.prisma.doctor.findUnique({
      where: { userId },
      select: { id: true, userId: true, specialty: true, tier: true, isActive: true, onboardedAt: true, user: { select: { name: true } } },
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
      create: { consultationId: id, uploadedById: u.id, key: body.key, kind: 'RX', name: body.name ?? `Prescription page ${count + 1}`, contentType: body.contentType },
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

  // ---- admin: partner organisations and their kiosks ----------------------------------------

  @RequirePermission('staff:manage')
  @Get('admin/organizations')
  async organizations() {
    const { start, end } = dhakaMonthRange(dhakaMonthKey(new Date()));
    const [orgs, sessions] = await Promise.all([
      this.prisma.organization.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { kiosks: { where: { role: 'PARTNER' } } } } } }),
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
    const o = await this.prisma.organization.findUnique({ where: { id } });
    if (!o) throw notFound('Organisation not found');
    return { ...o, kiosks: await this.team.list(id) };
  }

  @RequirePermission('staff:manage')
  @Post('admin/organizations')
  async createOrganization(@CurrentUser() actor: AuthUser, @Body(new ZodPipe(organizationCreateSchema)) body: z.output<typeof organizationCreateSchema>) {
    const { admin, ...org } = body;
    await this.assertUnique(org.code, org.slug);
    if (admin) await this.team.assertFree(admin.phone);
    const o = await this.prisma.organization.create({ data: org });
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.create', entity: 'Organization', entityId: o.id } });
    if (admin) await this.team.add(o.id, { ...admin, partnerRole: 'OWNER' }, actor.id);
    return this.organization(o.id);
  }

  private async assertUnique(code: string, slug: string, id?: string) {
    const not = id ? { id: { not: id } } : {};
    if (await this.prisma.organization.findFirst({ where: { code, ...not } })) throw conflict('CODE_IN_USE', 'Another partner already uses this code');
    if (await this.prisma.organization.findFirst({ where: { slug, ...not } })) throw conflict('SLUG_IN_USE', 'Another partner already uses this portal address');
  }

  @RequirePermission('staff:manage')
  @Patch('admin/organizations/:id')
  async updateOrganization(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(organizationFullSchema)) body: z.output<typeof organizationFullSchema>) {
    await this.assertUnique(body.code, body.slug, id);
    const r = await this.prisma.organization.updateMany({ where: { id }, data: body });
    if (r.count === 0) throw notFound('Organisation not found');
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'organization.update', entity: 'Organization', entityId: id, data: { isActive: body.isActive, ratePoisha: body.ratePoisha, slug: body.slug } } });
    return this.organization(id);
  }

  /** A signed upload for a partner's logo into the public images bucket. */
  @RequirePermission('staff:manage')
  @Post('admin/organizations/logo-upload-url')
  logoUploadUrl(@Body(new ZodPipe(productImageUploadSchema)) body: z.output<typeof productImageUploadSchema>) {
    return this.storage.productImageUploadUrl(body.contentType, 'partners');
  }

  /** Adds someone to a partner's team (an admin or desk staff), who then signs in at the partner portal. */
  @RequirePermission('staff:manage')
  @Post('admin/organizations/:id/kiosks')
  async addKiosk(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(kioskAccountSchema)) body: z.output<typeof kioskAccountSchema>) {
    if (!(await this.prisma.organization.count({ where: { id } }))) throw notFound('Organisation not found');
    await this.team.add(id, body, actor.id);
    return this.organization(id);
  }

  /** A shared device for a partner, with the code that signs it in; the centre's admin can do this too. */
  @RequirePermission('staff:manage')
  @Post('admin/organizations/:id/kiosk-devices')
  async addKioskDevice(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(kioskDeviceSchema)) body: z.output<typeof kioskDeviceSchema>) {
    if (!(await this.prisma.organization.count({ where: { id } }))) throw notFound('Organisation not found');
    return this.team.addKiosk(id, body.name, actor.id);
  }

  @RequirePermission('staff:manage')
  @Post('admin/organizations/:id/kiosk-devices/:userId/code')
  kioskDeviceCode(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('userId') userId: string) {
    return this.team.kioskCode(id, userId, actor.id);
  }

  @RequirePermission('staff:manage')
  @Delete('admin/organizations/:id/kiosks/:userId')
  async removeKiosk(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('userId') userId: string) {
    await this.team.remove(id, userId, actor.id);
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

  // ---- admin: partner bills ---------------------------------------------------------------------

  /** Every partner's bills, newest month first, with what is still to be collected. */
  @RequirePermission('ledger:manage')
  @Get('admin/partner-invoices')
  invoices(@Query('month') month?: string) {
    return this.partnerBilling.listAll(month && /^\d{4}-\d{2}$/.test(month) ? month : undefined);
  }

  /** Drafts last month's bills now, without waiting for the month-end job. */
  @RequirePermission('ledger:manage')
  @Post('admin/partner-invoices/draft')
  async draftInvoices(@CurrentUser() actor: AuthUser) {
    const month = previousMonthKey(dhakaMonthKey(new Date()));
    const drafted = await this.partnerBilling.draft(month);
    await this.prisma.auditLog.create({ data: { actorId: actor.id, action: 'partner.invoice.draft', entity: 'PartnerInvoice', data: { month, drafted } } });
    return { month, drafted };
  }

  @RequirePermission('ledger:manage')
  @Post('admin/partner-invoices/:id/pay')
  payInvoice(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body(new ZodPipe(payoutPaySchema)) body: z.output<typeof payoutPaySchema>) {
    return this.partnerBilling.markPaid(id, actor.id, body.method, body.reference);
  }

  @RequirePermission('ledger:manage')
  @Get('admin/partner-invoices/:id')
  invoice(@Param('id') id: string) {
    return this.partnerBilling.one(id);
  }

  // ---- doctor: reading a handwritten prescription ------------------------------------------------

  /**
   * Reads photographed pages into a draft the doctor checks. Nothing is saved: the doctor confirms or rewrites it
   * first. The page images are deleted afterwards; the PDF kept with the visit is uploaded separately.
   */
  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/rx-read')
  async rxReadPages(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rxReadSchema)) body: z.output<typeof rxReadSchema>) {
    const d = await this.doctorFor(u.id);
    await this.rxBooking(d.id, id);
    if (body.keys.some((k) => !k.startsWith(`consult/${id}/`) || k.includes('..'))) throw badRequest('INVALID_FILE', 'Upload the photo again');
    if (await this.prisma.consultationFile.count({ where: { key: { in: body.keys } } })) throw badRequest('INVALID_FILE', 'Upload the photo again');
    try {
      return await this.reader.read(body.keys);
    } finally {
      await Promise.all(body.keys.map((k) => this.storage.remove(k)));
    }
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
