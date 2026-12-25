import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { careArea, RX_VALID_DAYS } from '@albarakah/domain';
import { type AuthUser, CurrentUser, ENV, type Env, forbidden, notFound, PRISMA, Public, RequirePermission } from '@albarakah/nest-common';
import QRCode from 'qrcode';
import { readRx } from '../consultations/rx.js';
import { StorageService } from '../storage/storage.module.js';
import { MeetingsService } from './meetings.service.js';

/**
 * The QR code a patient scans to keep their prescription and follow-ups on their own phone. Made for kiosks, where
 * the device belongs to the medical centre, and useful to anyone who wants it on paper. The link is a bearer token,
 * so the public page shows only what is on a printed prescription: no phone number, no history, no triage.
 */
@Controller()
export class ShareController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(ENV) private readonly env: Env,
    private readonly meetings: MeetingsService,
    private readonly storage: StorageService,
  ) {}

  private async card(id: string) {
    const url = this.meetings.shareUrl(id);
    const qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1f33', light: '#ffffff' } });
    return { url, qrSvg: qr };
  }

  @RequirePermission('consultation:book')
  @Get('consultations/:id/share')
  async patientShare(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    if (!(await this.prisma.consultation.count({ where: { id, customerId: u.id, status: { in: ['CONFIRMED', 'COMPLETED'] } } }))) throw notFound('Booking not found');
    return this.card(id);
  }

  @RequirePermission('doctor:work')
  @Get('doctor/bookings/:id/share')
  async doctorShare(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    if (!(await this.prisma.consultation.count({ where: { id, doctor: { userId: u.id } } }))) throw notFound('Booking not found');
    return this.card(id);
  }

  @RequirePermission('partner:desk')
  @Get('partner/sessions/:id/share')
  async deskShare(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { kioskOrgId: true, partnerRole: true } });
    if (!me?.kioskOrgId) throw forbidden('This account is not linked to a medical partner');
    if (!(await this.prisma.consultation.count({ where: { id, organizationId: me.kioskOrgId, ...(me.partnerRole === 'KIOSK' ? { customerId: u.id } : {}) } }))) throw notFound('Session not found');
    return this.card(id);
  }

  /** What the QR opens: the prescription, scanned pages, the follow-up date and any call the doctor booked. */
  @Public()
  @Get('share/consultations/:id')
  async open(@Param('id') id: string, @Query('t') token?: string) {
    if (!token || !this.meetings.checkShareToken(id, token)) throw notFound('This link is not valid. Ask the medical centre for a new code.');
    const c = await this.prisma.consultation.findUnique({
      where: { id },
      include: {
        doctor: { select: { id: true, specialty: true, bmdcNo: true, qualifications: true, workplace: true, photoUrl: true, user: { select: { name: true } } } },
        customer: { select: { name: true } },
        organization: { select: { name: true, displayName: true, logoUrl: true, primaryColor: true, supportPhone: true } },
        files: { where: { kind: 'RX' }, select: { id: true, key: true, name: true, contentType: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
      },
    });
    if (!c || !['CONFIRMED', 'COMPLETED'].includes(c.status)) throw notFound('This visit is not available');
    const done = c.status === 'COMPLETED';
    const rx = done ? readRx(c.prescription) : null;
    const writtenAt = c.prescription ? (c.prescribedAt ?? c.updatedAt) : c.files[0]?.createdAt ?? null;
    const followUpOn = rx?.followUpDays && writtenAt ? new Date(writtenAt.getTime() + rx.followUpDays * 86_400_000) : null;
    const meetings = (await this.meetings.forConsultation(id)).filter((m) => m.status === 'SCHEDULED' || m.status === 'LIVE');
    const store = this.env.STORE_URL.replace(/\/$/, '');
    return {
      code: c.code, status: c.status, startsAt: c.startsAt,
      patientName: c.patientName || c.customer.name || null, memberId: c.memberId,
      areaLabel: c.specialty ? careArea(c.specialty).label : null,
      organization: c.organization ? { name: c.organization.displayName || c.organization.name, logoUrl: c.organization.logoUrl, primaryColor: c.organization.primaryColor, supportPhone: c.organization.supportPhone } : null,
      doctor: c.doctor ? { name: c.doctor.user.name, specialty: c.doctor.specialty, bmdcNo: c.doctor.bmdcNo, qualifications: c.doctor.qualifications, workplace: c.doctor.workplace, photoUrl: c.doctor.photoUrl } : null,
      prescription: rx,
      prescribedAt: done ? writtenAt : null,
      rxValidUntil: done && writtenAt ? new Date(writtenAt.getTime() + RX_VALID_DAYS * 86_400_000) : null,
      followUpOn,
      files: done ? await Promise.all(c.files.map(async (f) => ({ id: f.id, name: f.name, contentType: f.contentType, createdAt: f.createdAt, url: await this.storage.signedReadUrl(f.key) }))) : [],
      // Our own calls ring on the chat page, which the patient opens from its own code or text message.
      meetings: meetings.map(({ id: mid, title, startsAt, endsAt, status, joinUrl, provider, own }) => ({ id: mid, title, startsAt, endsAt, status, joinUrl, provider, own })),
      bookAgainUrl: c.doctor && !c.organizationId ? `${store}/doctors/${c.doctor.id}` : `${store}/doctors`,
    };
  }
}
