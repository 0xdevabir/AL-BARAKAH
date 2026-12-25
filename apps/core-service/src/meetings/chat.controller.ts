import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Param, Post, Query } from '@nestjs/common';
import { chatMessageSchema, chatUploadSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { type AuthUser, badRequest, conflict, CurrentUser, notFound, PRISMA, Public, REDIS, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import QRCode from 'qrcode';
import type { z } from 'zod';
import { Alerts } from '../notifications/alerts.js';
import { StorageService } from '../storage/storage.module.js';
import { MeetingsService } from './meetings.service.js';

/** Live updates for one open chat window: new messages, read receipts and typing. */
export const chatChannel = (consultationId: string) => `chat:${consultationId}`;
/** After a visit the patient can still ask questions for at least this long, or until the follow-up date. */
const AFTER_VISIT_DAYS = 7;
/** At most one inbox row per conversation in this window; the badge and live push cover the rest. */
const NOTIFY_QUIET_MS = 15 * 60_000;
const HISTORY = 200;
/** Messages one QR code can send. Plenty for a visit, and a limit on what a passed-around link can do. */
const MAX_PHONE_MESSAGES = 150;

type Side = 'patient' | 'doctor' | 'desk';
type Session = {
  c: Awaited<ReturnType<ChatService['load']>>;
  side: Side;
  open: boolean;
  closesAt: Date | null;
  doctorUserId: string;
  /** Whose account the messages are stored under. */
  userId: string;
  /** Sent in live events so a window can ignore its own typing. */
  by: string;
  viaPhone: boolean;
};

/**
 * Secure messaging between a patient and their doctor about one consultation, with photos and PDFs.
 * Open while the visit is booked and for a week after it (longer if the doctor asked for a follow-up).
 */
@Injectable()
export class ChatService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly storage: StorageService,
    private readonly alerts: Alerts,
    private readonly meetings: MeetingsService,
  ) {}

  async load(consultationId: string) {
    const c = await this.prisma.consultation.findUnique({
      where: { id: consultationId },
      select: {
        id: true, code: true, status: true, customerId: true, organizationId: true, prescription: true, prescribedAt: true, updatedAt: true, patientName: true,
        customer: { select: { name: true } },
        doctor: { select: { userId: true, specialty: true, photoUrl: true, user: { select: { name: true } } } },
      },
    });
    if (!c?.doctor) throw notFound('Conversation not found');
    return { ...c, doctor: c.doctor };
  }

  private window(c: Awaited<ReturnType<ChatService['load']>>) {
    const followUp = Number((c.prescription as { followUpDays?: number } | null)?.followUpDays ?? 0);
    const closedAt = (c.prescribedAt ?? c.updatedAt).getTime() + Math.max(AFTER_VISIT_DAYS, followUp + 2) * 86_400_000;
    const open = c.status === 'CONFIRMED' || (c.status === 'COMPLETED' && Date.now() < closedAt);
    return { open, closesAt: c.status === 'COMPLETED' ? new Date(closedAt) : null, doctorUserId: c.doctor.userId };
  }

  /** Who the user is in this conversation, or 404: the patient, the doctor, or the kiosk desk that booked it. */
  async asUser(userId: string, consultationId: string): Promise<Session> {
    const c = await this.load(consultationId);
    let side: Side | null = null;
    if (c.doctor.userId === userId) side = 'doctor';
    else if (c.customerId === userId) side = c.organizationId ? 'desk' : 'patient';
    else if (c.organizationId) {
      // Any of the centre's people can follow up on its students' visits; a kiosk only has its own.
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { kioskOrgId: true, partnerRole: true } });
      if (u?.kioskOrgId === c.organizationId && u.partnerRole !== 'KIOSK') side = 'desk';
    }
    if (!side) throw notFound('Conversation not found');
    return { c, side, ...this.window(c), userId, by: userId, viaPhone: false };
  }

  /** The patient's own phone, opened from the QR code in the chat. It stops working when the conversation closes. */
  async asPhone(consultationId: string, token?: string): Promise<Session> {
    if (!this.meetings.checkPhoneToken(consultationId, token)) throw notFound('This code is not valid. Scan the new one on the screen.');
    const c = await this.load(consultationId);
    const w = this.window(c);
    if (!w.open) throw notFound('This visit has closed. Your prescription is on the code the medical centre gave you.');
    return { c, side: 'patient', ...w, userId: c.customerId, by: `phone:${consultationId}`, viaPhone: true };
  }

  async thread(s: Session) {
    const { id } = s.c;
    const rows = await this.prisma.consultationMessage.findMany({
      where: { consultationId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: HISTORY,
      select: { id: true, senderId: true, viaPhone: true, body: true, fileKey: true, fileName: true, contentType: true, readAt: true, createdAt: true, sender: { select: { name: true, role: true } } },
    });
    // Opening the thread reads it; the sender sees the ticks turn blue.
    const unseen = rows.filter((r) => r.senderId !== s.userId && !r.readAt).map((r) => r.id);
    if (unseen.length) {
      await this.prisma.consultationMessage.updateMany({ where: { id: { in: unseen } }, data: { readAt: new Date() } });
      await this.redis.publish(chatChannel(id), JSON.stringify({ type: 'read', by: s.by })).catch(() => 0);
      await this.prisma.notification.updateMany({ where: { userId: s.userId, kind: 'chat.message', readAt: null, link: { contains: id } }, data: { readAt: new Date() } });
    }
    const messages = await Promise.all(rows.reverse().map(async (r) => ({
      // The kiosk and the patient's phone are the same side of the conversation.
      id: r.id, mine: r.senderId === s.userId, viaPhone: r.viaPhone, from: r.sender.role === 'DOCTOR' ? 'doctor' : 'patient', senderName: r.sender.name,
      body: r.body, createdAt: r.createdAt, readAt: unseen.includes(r.id) ? new Date() : r.readAt,
      file: r.fileKey ? { name: r.fileName ?? 'File', contentType: r.contentType ?? '', url: await this.storage.signedReadUrl(r.fileKey) } : null,
    })));
    const peer = s.side === 'doctor'
      ? { name: this.patientName(s), role: 'patient' as const, specialty: null, photoUrl: null }
      : { name: s.c.doctor.user.name, role: 'doctor' as const, specialty: s.c.doctor.specialty, photoUrl: s.c.doctor.photoUrl || null };
    return { consultationId: id, code: s.c.code, status: s.c.status, side: s.side, patientName: this.patientName(s), open: s.open, closesAt: s.closesAt, peer, messages };
  }

  private patientName(s: Session) {
    return s.c.patientName || s.c.customer.name || 'Patient';
  }

  uploadUrl(s: Session, contentType: string) {
    this.mustBeOpen(s);
    return this.storage.consultationFileUploadUrl(s.c.id, contentType);
  }

  private mustBeOpen(s: Session) {
    if (!s.open) throw conflict('CHAT_CLOSED', 'This conversation has closed. Book a follow-up to ask more.');
  }

  async send(s: Session, body: z.output<typeof chatMessageSchema>) {
    this.mustBeOpen(s);
    const { id } = s.c;
    // Only keys minted for this consultation, so nobody can attach another patient's file.
    if (body.file && (!body.file.key.startsWith(`consult/${id}/`) || body.file.key.includes('..'))) throw badRequest('INVALID_FILE', 'Upload the file again');
    if (s.viaPhone && (await this.prisma.consultationMessage.count({ where: { consultationId: id, viaPhone: true } })) >= MAX_PHONE_MESSAGES) {
      throw conflict('TOO_MANY_MESSAGES', 'No more messages can be sent from this phone');
    }
    const m = await this.prisma.consultationMessage.create({
      data: { consultationId: id, senderId: s.userId, viaPhone: s.viaPhone, body: body.body, fileKey: body.file?.key, fileName: body.file?.name, contentType: body.file?.contentType },
      select: { id: true, createdAt: true },
    });
    await this.redis.publish(chatChannel(id), JSON.stringify({ type: 'message', id: m.id, by: s.by })).catch(() => 0);
    const fromDoctor = s.side === 'doctor';
    const me = fromDoctor ? s.c.doctor.user.name : this.patientName(s);
    const preview = body.body ? body.body.slice(0, 120) : `📎 ${body.file!.name}`;
    // The other side: the doctor, or the account that booked (the patient or the kiosk desk).
    const peer = fromDoctor ? s.c.customerId : s.doctorUserId;
    const link = !fromDoctor ? `/doctor/bookings?id=${id}&chat=1` : s.c.organizationId ? `/session/${id}` : `/doctors/bookings/${id}?chat=1`;
    const recent = await this.prisma.notification.count({ where: { userId: peer, kind: 'chat.message', link, readAt: null, createdAt: { gt: new Date(Date.now() - NOTIFY_QUIET_MS) } } });
    const event = { type: 'chat.message' as const, consultationId: id, from: me, preview };
    if (recent) await this.alerts.push(peer, event);
    else await this.alerts.send([{ userId: peer, kind: 'chat.message', title: `New message from ${me}`, body: preview, link, event }]);
    return { id: m.id, createdAt: m.createdAt };
  }

  /** "Typing…" in the other window; nothing is stored. */
  async typing(s: Session) {
    await this.redis.publish(chatChannel(s.c.id), JSON.stringify({ type: 'typing', by: s.by })).catch(() => 0);
    return { ok: true };
  }

  async ticket(s: Session) {
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(`sse:${ticket}`, chatChannel(s.c.id), 'EX', 60);
    return { ticket, me: s.by };
  }

  /** The QR code that opens this conversation on the patient's own phone, so they can use its camera. */
  async phoneCard(s: Session) {
    this.mustBeOpen(s);
    const url = this.meetings.phoneUrl(s.c.id);
    return { url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1f33', light: '#ffffff' } }) };
  }
}

@Controller('chat')
export class ChatController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, private readonly chat: ChatService) {}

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
    return this.chat.thread(await this.chat.asUser(u.id, id));
  }

  @RequirePermission('self:read')
  @Get(':id/phone')
  async phone(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.phoneCard(await this.chat.asUser(u.id, id));
  }

  @RequirePermission('self:read')
  @Post(':id/upload-url')
  async uploadUrl(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(chatUploadSchema)) body: z.output<typeof chatUploadSchema>) {
    return this.chat.uploadUrl(await this.chat.asUser(u.id, id), body.contentType);
  }

  @RequirePermission('self:read')
  @Post(':id/messages')
  async send(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(chatMessageSchema)) body: z.output<typeof chatMessageSchema>) {
    return this.chat.send(await this.chat.asUser(u.id, id), body);
  }

  @RequirePermission('self:read')
  @Post(':id/typing')
  async typing(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.typing(await this.chat.asUser(u.id, id));
  }

  @RequirePermission('self:read')
  @Post(':id/ticket')
  async ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.chat.ticket(await this.chat.asUser(u.id, id));
  }
}

/** The same conversation on the patient's own phone. No account: the token from the QR code opens this visit only. */
@Public()
@Controller('guest/chat')
export class GuestChatController {
  constructor(private readonly chat: ChatService) {}

  @Get(':id')
  async thread(@Param('id') id: string, @Query('t') t?: string) {
    return this.chat.thread(await this.chat.asPhone(id, t));
  }

  @Post(':id/upload-url')
  async uploadUrl(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(chatUploadSchema)) body: z.output<typeof chatUploadSchema>) {
    return this.chat.uploadUrl(await this.chat.asPhone(id, t), body.contentType);
  }

  @Post(':id/messages')
  async send(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(chatMessageSchema)) body: z.output<typeof chatMessageSchema>) {
    return this.chat.send(await this.chat.asPhone(id, t), body);
  }

  @Post(':id/typing')
  async typing(@Param('id') id: string, @Query('t') t: string) {
    return this.chat.typing(await this.chat.asPhone(id, t));
  }

  @Post(':id/ticket')
  async ticket(@Param('id') id: string, @Query('t') t: string) {
    return this.chat.ticket(await this.chat.asPhone(id, t));
  }
}
