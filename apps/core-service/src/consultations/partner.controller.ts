import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  centrePatientSchema, centreSettingsSchema, kioskAccountSchema, kioskDeviceSchema, partnerMemberUpdateSchema, partnerSessionSchema, productImageUploadSchema,
} from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { CARE_AREAS, careArea, dhakaDayStart, dhakaMonthKey, dhakaMonthRange, previousMonthKey, RX_VALID_DAYS } from '@albarakah/domain';
import {
  type AuthUser, badRequest, conflict, CurrentUser, forbidden, notFound, PRISMA, Public, RequirePermission, ZodPipe,
} from '@albarakah/nest-common';
import type { z } from 'zod';
import { SettingsService } from '../settings/settings.module.js';
import { StorageService } from '../storage/storage.module.js';
import { ConsultationsService } from './consultations.module.js';
import { pastVisits } from './centre-patients.js';
import { LiveDesk } from './live-desk.module.js';
import { PartnerBilling } from './partner-billing.js';
import { PartnerTeam } from './partner-team.js';
import { readRx } from './rx.js';

/** What anyone may see of a partner: enough to paint its sign-in page. */
export const BRAND_SELECT = {
  id: true, name: true, code: true, slug: true, isActive: true, displayName: true, tagline: true, logoUrl: true,
  primaryColor: true, accentColor: true, welcomeText: true, supportPhone: true, patientNoun: true,
  memberIdLabel: true, memberIdRequired: true, careAreas: true,
} as const;

const monthParam = (m?: string) => (m && /^\d{4}-\d{2}$/.test(m) ? m : dhakaMonthKey(new Date()));
const SESSION_SELECT = {
  id: true, code: true, status: true, createdAt: true, startsAt: true, endsAt: true, acceptedAt: true, specialty: true,
  patientName: true, memberId: true, reason: true, feePoisha: true, customerId: true,
  doctor: { select: { specialty: true, photoUrl: true, user: { select: { name: true } } } },
  customer: { select: { name: true } },
} as const;

/** How long a finished visit stays open on a kiosk, for the patient to read and scan their prescription. */
const KIOSK_KEEPS_MS = 30 * 60_000;

/**
 * The partner portal: a medical centre's own system. Its kiosks and desk staff send patients to a live doctor and
 * follow each session to the prescription; its admins run the team, the kiosks, the look of the portal, reports and
 * bills. Everything is scoped to the signed-in account's organisation, and a kiosk only ever sees its own visits.
 */
@Controller('partner')
export class PartnerController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    // ConsultationsService lives in the module that registers this controller; resolving it on use (not in the
    // constructor signature) keeps the two files from needing each other while they load.
    private readonly moduleRef: ModuleRef,
    private readonly desk: LiveDesk,
    private readonly settings: SettingsService,
    private readonly storage: StorageService,
    private readonly staff: PartnerTeam,
    private readonly billing: PartnerBilling,
  ) {}

  /** The signed-in partner staff member and their organisation; refuses accounts whose partner was removed. */
  private async me(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, phone: true, partnerRole: true, kioskOrg: { select: BRAND_SELECT } },
    });
    if (!u?.kioskOrg) throw forbidden('This account is not linked to a medical partner');
    return { ...u, org: u.kioskOrg };
  }

  private async owner(userId: string) {
    const m = await this.me(userId);
    if (m.partnerRole !== 'OWNER') throw forbidden('Only the centre’s admin can do this');
    return m;
  }

  /** People, not shared devices: anyone standing at a kiosk could otherwise read the centre's records. */
  private async person(userId: string) {
    const m = await this.me(userId);
    if (m.partnerRole === 'KIOSK') throw forbidden('This is not available on a kiosk');
    return m;
  }

  /** Which of the centre's visits this account may open: all of them, or on a kiosk only the ones it is busy with. */
  private visits(m: { id: string; partnerRole: string | null; org: { id: string } }) {
    if (m.partnerRole !== 'KIOSK') return { organizationId: m.org.id };
    return { organizationId: m.org.id, customerId: m.id, createdAt: { gte: new Date(Date.now() - 86_400_000) }, OR: [{ status: 'CONFIRMED' as const }, { updatedAt: { gte: new Date(Date.now() - KIOSK_KEEPS_MS) } }] };
  }

  /** Branding for the sign-in page at partners.<domain>/<slug>. Switched-off partners still show who they are. */
  @Public()
  @Get('brand/:slug')
  async brand(@Param('slug') slug: string) {
    const o = await this.prisma.organization.findUnique({ where: { slug: slug.toLowerCase() }, select: BRAND_SELECT });
    if (!o) throw notFound('No medical partner at this address');
    return o;
  }

  @RequirePermission('partner:desk')
  @Get('me')
  async whoami(@CurrentUser() u: AuthUser) {
    const m = await this.me(u.id);
    const [s, live] = await Promise.all([this.settings.get(), this.desk.liveDoctors()]);
    return {
      user: { id: m.id, name: m.name, phone: m.partnerRole === 'KIOSK' ? '' : m.phone, partnerRole: m.partnerRole ?? 'DESK' },
      org: m.org,
      careAreas: CARE_AREAS.filter((a) => !m.org.careAreas.length || m.org.careAreas.includes(a.key)).map((a) => a.key),
      doctorsOnline: live.length,
      responseMinutes: s.instantResponseMinutes,
    };
  }

  /** Sends a patient to the live doctors. No payment: the centre is billed monthly for completed sessions. */
  @RequirePermission('partner:desk')
  @Post('sessions')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(partnerSessionSchema)) body: z.output<typeof partnerSessionSchema>) {
    const m = await this.me(u.id);
    if (!m.org.isActive) throw conflict('KIOSK_INACTIVE', 'This partner desk is switched off. Please contact BarakaBari.');
    if (m.org.memberIdRequired && !body.memberId) throw badRequest('MEMBER_ID', `Enter the ${m.org.memberIdLabel}`);
    if (m.org.careAreas.length && !m.org.careAreas.includes(body.triage.area)) throw badRequest('AREA_NOT_OFFERED', 'This kind of care is not offered at this desk');
    const c = await this.moduleRef.get(ConsultationsService, { strict: false }).instant({ id: m.id, phone: m.phone, kioskOrgId: m.org.id }, body);
    return { id: c.id, code: c.code, status: c.status };
  }

  /** The desk's queue (today) or history (a month), newest first, across the whole team. */
  @RequirePermission('partner:desk')
  @Get('sessions')
  async list(@CurrentUser() u: AuthUser, @Query('scope') scope?: string, @Query('month') month?: string, @Query('q') q?: string) {
    const m = await this.me(u.id);
    if (m.partnerRole === 'KIOSK' && (scope || q)) throw forbidden('This is not available on a kiosk');
    const range = scope === 'month' ? dhakaMonthRange(monthParam(month)) : { start: new Date(dhakaDayStart(new Date())), end: new Date(Date.now() + 86_400_000) };
    const needle = q?.trim();
    const rows = await this.prisma.consultation.findMany({
      where: {
        AND: [this.visits(m)], createdAt: { gte: range.start, lt: range.end },
        ...(needle ? { OR: [{ patientName: { contains: needle, mode: 'insensitive' as const } }, { memberId: { contains: needle, mode: 'insensitive' as const } }, { code: { contains: needle.toUpperCase() } }] } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
      select: SESSION_SELECT,
    });
    return rows.map(({ doctor, customer, customerId: _c, ...r }) => ({
      ...r, areaLabel: careArea(r.specialty).label, doctor: doctor?.user.name ?? null, doctorSpecialty: doctor?.specialty ?? null, doctorPhoto: doctor?.photoUrl ?? null, sentBy: customer.name,
    }));
  }

  @RequirePermission('partner:desk')
  @Get('sessions/:id')
  async one(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.me(u.id);
    const c = await this.prisma.consultation.findFirst({
      where: { id, ...this.visits(m) },
      include: {
        doctor: { select: { specialty: true, bmdcNo: true, qualifications: true, workplace: true, photoUrl: true, user: { select: { name: true } } } },
        customer: { select: { name: true } },
        files: { where: { kind: 'RX' }, select: { id: true, key: true, contentType: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!c) throw notFound('Session not found');
    const picked = c.status === 'CONFIRMED' && !!c.acceptedAt;
    // Same rule as the patient's own page: our audio call opens once a doctor has picked the patient up.
    const call = await this.prisma.meeting.findFirst({ where: { consultationId: c.id, status: { in: ['LIVE', 'SCHEDULED'] } }, orderBy: [{ status: 'desc' }, { startsAt: 'asc' }], select: { joinUrl: true, startsAt: true, status: true, title: true } });

    const rxPhotos = await Promise.all(c.files.map(async (f) => ({ id: f.id, contentType: f.contentType, createdAt: f.createdAt, url: await this.storage.signedReadUrl(f.key) })));
    const writtenAt = c.prescription ? (c.prescribedAt ?? c.updatedAt) : c.files[0]?.createdAt ?? null;
    const s = await this.settings.get();
    return {
      id: c.id, code: c.code, status: c.status, createdAt: c.createdAt, startsAt: c.startsAt, endsAt: c.endsAt, acceptedAt: c.acceptedAt,
      patientName: c.patientName, memberId: c.memberId, patientPhone: c.patientPhone, reason: c.reason, triage: c.triage,
      areaLabel: careArea(c.specialty).label, specialty: careArea(c.specialty).specialty,
      sentBy: c.customer.name,
      waitingSince: c.status === 'CONFIRMED' && !c.acceptedAt ? c.startsAt : null,
      responseMinutes: s.instantResponseMinutes,
      callOpen: picked, callSeconds: c.callSeconds, patientId: m.partnerRole === 'KIOSK' ? null : c.patientId,
      photoUrl: c.photoKey ? await this.storage.signedReadUrl(c.photoKey) : null,
      doctorsOnline: c.status === 'CONFIRMED' && !c.acceptedAt ? (await this.desk.liveDoctors()).length : null,
      nextCall: call ? { startsAt: call.startsAt, status: call.status, title: call.title } : null,
      prescription: c.status === 'COMPLETED' ? readRx(c.prescription) : null,
      rxPhotos: c.status === 'COMPLETED' ? rxPhotos : [],
      rxValidUntil: writtenAt && c.status === 'COMPLETED' ? new Date(writtenAt.getTime() + RX_VALID_DAYS * 86_400_000) : null,
      doctor: c.doctor
        ? { name: c.doctor.user.name, specialty: c.doctor.specialty, bmdcNo: c.doctor.bmdcNo, qualifications: c.doctor.qualifications, workplace: c.doctor.workplace, photoUrl: c.doctor.photoUrl }
        : null,
    };
  }

  // ---- the centre's students --------------------------------------------------------------------

  /** Everyone the centre has sent to a doctor, most recent first. */
  @RequirePermission('partner:desk')
  @Get('patients')
  async patients(@CurrentUser() u: AuthUser, @Query('q') q?: string) {
    const m = await this.person(u.id);
    const needle = typeof q === 'string' ? q.trim().slice(0, 80) : '';
    const rows = await this.prisma.centrePatient.findMany({
      where: {
        organizationId: m.org.id,
        ...(needle ? { OR: [{ name: { contains: needle, mode: 'insensitive' as const } }, { memberId: { contains: needle, mode: 'insensitive' as const } }, { phone: { contains: needle.replace(/^0/, '') } }] } : {}),
      },
      orderBy: { lastVisitAt: 'desc' }, take: 100,
      select: { id: true, name: true, phone: true, memberId: true, sex: true, birthYear: true, lastVisitAt: true, createdAt: true, photoKey: true, _count: { select: { consultations: { where: { status: 'COMPLETED' } } } } },
    });
    return Promise.all(rows.map(async ({ photoKey, _count, ...r }) => ({ ...r, visits: _count.consultations, photoUrl: photoKey ? await this.storage.signedReadUrl(photoKey) : null })));
  }

  @RequirePermission('partner:desk')
  @Get('patients/:id')
  async patient(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.person(u.id);
    const p = await this.prisma.centrePatient.findFirst({ where: { id, organizationId: m.org.id } });
    if (!p) throw notFound('Student not found');
    const { photoKey, organizationId: _o, ...rest } = p;
    // The desk sees that a visit happened and its prescription is on the visit page; the same people already see that.
    return { ...rest, photoUrl: photoKey ? await this.storage.signedReadUrl(photoKey) : null, visits: await pastVisits(this.prisma, { patientId: id }, undefined, 100) };
  }

  @RequirePermission('partner:desk')
  @Patch('patients/:id')
  async updatePatient(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(centrePatientSchema)) body: z.output<typeof centrePatientSchema>) {
    const m = await this.person(u.id);
    const r = await this.prisma.centrePatient.updateMany({ where: { id, organizationId: m.org.id }, data: body });
    if (r.count === 0) throw notFound('Student not found');
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'partner.patient.update', entity: 'CentrePatient', entityId: id } });
    return this.patient(u, id);
  }

  // ---- the centre's bill --------------------------------------------------------------------------

  /** This month so far and every month-end bill. Owners only. */
  @RequirePermission('partner:desk')
  @Get('billing')
  async bills(@CurrentUser() u: AuthUser) {
    return this.billing.forPartner((await this.owner(u.id)).org.id);
  }

  @RequirePermission('partner:desk')
  @Get('billing/:id')
  async bill(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.billing.one(id, (await this.owner(u.id)).org.id);
  }

  /** Takes a patient off the doctors' board while nobody has picked them up yet. */
  @RequirePermission('partner:desk')
  @Post('sessions/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.me(u.id);
    const r = await this.prisma.consultation.updateMany({
      where: { id, ...this.visits(m), status: 'CONFIRMED', doctorId: null, acceptedAt: null },
      data: { status: 'CANCELLED', cancelledBy: 'PATIENT', cancelReason: 'Withdrawn at the partner desk' },
    });
    if (r.count === 0) throw conflict('TOO_LATE', 'A doctor has already picked this patient up');
    await this.desk.publish({ type: 'request.gone', id, reason: 'cancelled' });
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'partner.session.cancel', entity: 'Consultation', entityId: id } });
    return { ok: true };
  }

  /** The month's usage and what the centre owes: only sessions a doctor completed are billed. Owners only. */
  @RequirePermission('partner:desk')
  @Get('report')
  async report(@CurrentUser() u: AuthUser, @Query('month') month?: string) {
    const m = await this.owner(u.id);
    const key = monthParam(month);
    const { start, end } = dhakaMonthRange(key);
    const rows = await this.prisma.consultation.findMany({
      where: { organizationId: m.org.id, createdAt: { gte: start, lt: end } },
      orderBy: { createdAt: 'asc' },
      select: { status: true, createdAt: true, acceptedAt: true, feePoisha: true, specialty: true, patientName: true, memberId: true },
    });
    const completed = rows.filter((r) => r.status === 'COMPLETED');
    const byArea = new Map<string, number>();
    for (const r of completed) byArea.set(careArea(r.specialty).label, (byArea.get(careArea(r.specialty).label) ?? 0) + 1);
    // Sessions per day of the month, for the chart.
    const byDay = new Map<string, number>();
    for (const r of rows) {
      const d = r.createdAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
      byDay.set(d, (byDay.get(d) ?? 0) + 1);
    }
    const waits = completed.filter((r) => r.acceptedAt).map((r) => (r.acceptedAt!.getTime() - r.createdAt.getTime()) / 60_000);
    return {
      month: key, previousMonth: previousMonthKey(key),
      totals: {
        requests: rows.length,
        completed: completed.length,
        noShow: rows.filter((r) => r.status === 'NO_SHOW').length,
        cancelled: rows.filter((r) => r.status === 'CANCELLED').length,
        amountPoisha: completed.reduce((s, r) => s + r.feePoisha, 0),
        uniquePatients: new Set(completed.map((r) => r.memberId || r.patientName)).size,
        avgWaitMinutes: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
      },
      byArea: [...byArea].map(([label, sessions]) => ({ label, sessions })).sort((a, b) => b.sessions - a.sessions),
      byDay: [...byDay].map(([day, sessions]) => ({ day, sessions })).sort((a, b) => a.day.localeCompare(b.day)),
    };
  }

  // ---- the centre's admins: overview, settings, team and kiosks -----------------------------------

  /** The admin's first screen: today, the month so far, the last two weeks, and what is still to set up. */
  @RequirePermission('partner:desk')
  @Get('overview')
  async overview(@CurrentUser() u: AuthUser) {
    const m = await this.owner(u.id);
    const org = { organizationId: m.org.id };
    const today = new Date(dhakaDayStart(new Date()));
    const month = dhakaMonthRange(dhakaMonthKey(new Date()));
    const DAYS = 14;
    const first = new Date(today.getTime() - (DAYS - 1) * 86_400_000);
    const [todays, recent, done, invoices, live, accounts] = await Promise.all([
      this.prisma.consultation.findMany({ where: { ...org, createdAt: { gte: today } }, select: { status: true, acceptedAt: true, createdAt: true } }),
      this.prisma.consultation.findMany({ where: { ...org, createdAt: { gte: first } }, select: { createdAt: true } }),
      this.prisma.consultation.aggregate({ where: { ...org, status: 'COMPLETED', createdAt: { gte: month.start } }, _count: { _all: true }, _sum: { feePoisha: true } }),
      this.prisma.partnerInvoice.aggregate({ where: { ...org, status: 'PENDING' }, _sum: { amountPoisha: true }, _count: { _all: true } }),
      this.desk.liveDoctors(),
      this.staff.list(m.org.id),
    ]);
    const perDay = new Map<string, number>();
    for (let i = 0; i < DAYS; i++) perDay.set(dhakaDay(new Date(first.getTime() + i * 86_400_000)), 0);
    for (const r of recent) perDay.set(dhakaDay(r.createdAt), (perDay.get(dhakaDay(r.createdAt)) ?? 0) + 1);
    const kiosks = accounts.filter((a) => a.partnerRole === 'KIOSK');
    return {
      today: {
        waiting: todays.filter((r) => r.status === 'CONFIRMED' && !r.acceptedAt).length,
        live: todays.filter((r) => r.status === 'CONFIRMED' && r.acceptedAt).length,
        done: todays.filter((r) => r.status === 'COMPLETED').length,
      },
      month: { completed: done._count._all, amountPoisha: done._sum.feePoisha ?? 0 },
      due: { bills: invoices._count._all, amountPoisha: invoices._sum.amountPoisha ?? 0 },
      days: [...perDay].map(([day, sessions]) => ({ day, sessions })),
      doctorsOnline: live.length,
      kiosks,
      people: accounts.length - kiosks.length,
      setup: {
        branded: !!m.org.logoUrl || !!m.org.displayName, support: !!m.org.supportPhone,
        kiosk: kiosks.some((k) => k.signedIn), staff: accounts.length - kiosks.length > 1,
      },
    };
  }

  @RequirePermission('partner:desk')
  @Get('centre')
  async centre(@CurrentUser() u: AuthUser) {
    const m = await this.owner(u.id);
    return this.prisma.organization.findUniqueOrThrow({ where: { id: m.org.id }, select: { ...BRAND_SELECT, contactName: true, contactEmail: true, contactPhone: true } });
  }

  @RequirePermission('partner:desk')
  @Put('centre')
  async updateCentre(@CurrentUser() u: AuthUser, @Body(new ZodPipe(centreSettingsSchema)) body: z.output<typeof centreSettingsSchema>) {
    const m = await this.owner(u.id);
    const known = new Set<string>(CARE_AREAS.map((a) => a.key));
    if (body.careAreas.some((a) => !known.has(a))) throw badRequest('AREA', 'Choose kinds of care from the list');
    await this.prisma.organization.update({ where: { id: m.org.id }, data: body });
    await this.prisma.auditLog.create({ data: { actorId: u.id, action: 'partner.centre.update', entity: 'Organization', entityId: m.org.id } });
    return this.centre(u);
  }

  @RequirePermission('partner:desk')
  @Post('centre/logo-upload-url')
  async logoUploadUrl(@CurrentUser() u: AuthUser, @Body(new ZodPipe(productImageUploadSchema)) body: z.output<typeof productImageUploadSchema>) {
    await this.owner(u.id);
    return this.storage.productImageUploadUrl(body.contentType, 'partners');
  }

  /** Everyone at the centre: admins, desk staff, and the kiosks with whether each is signed in. */
  @RequirePermission('partner:desk')
  @Get('team')
  async team(@CurrentUser() u: AuthUser) {
    return this.staff.list((await this.person(u.id)).org.id);
  }

  @RequirePermission('partner:desk')
  @Post('team')
  async addMember(@CurrentUser() u: AuthUser, @Body(new ZodPipe(kioskAccountSchema)) body: z.output<typeof kioskAccountSchema>) {
    const m = await this.owner(u.id);
    await this.staff.add(m.org.id, body, u.id);
    return this.team(u);
  }

  @RequirePermission('partner:desk')
  @Patch('team/:userId')
  async updateMember(@CurrentUser() u: AuthUser, @Param('userId') userId: string, @Body(new ZodPipe(partnerMemberUpdateSchema)) body: z.output<typeof partnerMemberUpdateSchema>) {
    const m = await this.owner(u.id);
    await this.staff.update(m.org.id, userId, body, u.id);
    return this.team(u);
  }

  @RequirePermission('partner:desk')
  @Delete('team/:userId')
  async removeMember(@CurrentUser() u: AuthUser, @Param('userId') userId: string) {
    const m = await this.owner(u.id);
    // Whoever is doing this stays an admin, so a centre can never lock itself out.
    if (userId === u.id) throw badRequest('SELF', 'You cannot remove your own account');
    await this.staff.remove(m.org.id, userId, u.id);
    return this.team(u);
  }

  /** A new shared device, and the code that signs it in. */
  @RequirePermission('partner:desk')
  @Post('kiosks')
  async addKiosk(@CurrentUser() u: AuthUser, @Body(new ZodPipe(kioskDeviceSchema)) body: z.output<typeof kioskDeviceSchema>) {
    const m = await this.owner(u.id);
    return this.staff.addKiosk(m.org.id, body.name, u.id);
  }

  /** A fresh code for a kiosk: a first set-up that ran out of time, or a replacement tablet. */
  @RequirePermission('partner:desk')
  @Post('kiosks/:id/code')
  async kioskCode(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.owner(u.id);
    return this.staff.kioskCode(m.org.id, id, u.id);
  }
}

const dhakaDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
