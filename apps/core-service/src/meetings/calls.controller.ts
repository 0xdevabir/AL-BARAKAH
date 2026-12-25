import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { Body, Controller, Inject, Injectable, Param, Post, Query } from '@nestjs/common';
import { callRefSchema, callSignalSchema, callStartSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { type AuthUser, conflict, CurrentUser, ENV, type Env, notFound, PRISMA, Public, REDIS, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import { Alerts } from '../notifications/alerts.js';
import { WebPush } from '../notifications/push.js';
import { MeetingsService } from './meetings.service.js';

/** How long the other side's phone rings before the call counts as missed. */
const RING_SECONDS = 45;
const MAX_CALL_SECONDS = 3 * 3600;
export const callChannel = (id: string) => `call:${id}`;
const stateKey = (id: string) => `callstate:${id}`;

export type CallSide = 'doctor' | 'patient';
/** A signed-in user, or the patient's own phone holding the token from the chat QR code. */
type Caller = { userId: string } | { token: string | undefined };
export type CallState = { callId: string; by: CallSide; from: string; to: string | null; ringingAt: number; liveAt: number | null; name: string; video: boolean };

/**
 * Our own audio and video call between a doctor and a patient (or the centre's kiosk). It goes browser to browser over
 * WebRTC, encrypted; this controller only rings the other side and passes the connection messages through Redis.
 * One call per consultation: starting again replaces a call that was left hanging.
 */
@Injectable()
export class CallsService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
    private readonly alerts: Alerts,
    private readonly push: WebPush,
    private readonly meetings: MeetingsService,
  ) {}

  private async access(who: Caller, id: string) {
    if ('token' in who && !this.meetings.checkPhoneToken(id, who.token)) throw notFound('This code is not valid. Scan the new one on the screen.');
    const c = await this.prisma.consultation.findUnique({
      where: { id },
      select: {
        id: true, status: true, acceptedAt: true, customerId: true, organizationId: true, patientName: true,
        customer: { select: { name: true } }, doctor: { select: { userId: true, user: { select: { name: true } } } },
      },
    });
    if (!c?.doctor) throw notFound('Call not found');
    let side: CallSide | null = 'token' in who ? 'patient' : c.doctor.userId === who.userId ? 'doctor' : c.customerId === who.userId ? 'patient' : null;
    if (!side && c.organizationId && 'userId' in who) {
      const u = await this.prisma.user.findUnique({ where: { id: who.userId }, select: { kioskOrgId: true, partnerRole: true } });
      if (u?.kioskOrgId === c.organizationId && u.partnerRole !== 'KIOSK') side = 'patient';
    }
    if (!side) throw notFound('Call not found');
    return { c, side, users: [c.customerId, c.doctor.userId], doctorUserId: c.doctor.userId, doctorName: c.doctor.user.name ?? 'Doctor', patientName: c.patientName || c.customer.name || 'Patient' };
  }

  private async state(id: string): Promise<CallState | null> {
    const raw = await this.redis.get(stateKey(id));
    return raw ? (JSON.parse(raw) as CallState) : null;
  }

  private publish(id: string, event: Record<string, unknown>) {
    return this.redis.publish(callChannel(id), JSON.stringify(event)).catch(() => 0);
  }

  /** STUN finds the way through home routers; TURN relays for mobile networks that block direct calls. */
  private iceServers() {
    const list: { urls: string[]; username?: string; credential?: string }[] = [{ urls: this.env.STUN_URLS }];
    if (this.env.TURN_URLS.length && this.env.TURN_SECRET) {
      // coturn's time-limited credentials: a leaked pair stops working after a few hours.
      const username = `${Math.floor(Date.now() / 1000) + 4 * 3600}:call`;
      list.push({ urls: this.env.TURN_URLS, username, credential: createHmac('sha1', this.env.TURN_SECRET).update(username).digest('base64') });
    }
    return list;
  }

  async ticket(who: Caller, id: string) {
    const a = await this.access(who, id);
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(`sse:${ticket}`, callChannel(id), 'EX', 60);
    return { ticket, side: a.side, iceServers: this.iceServers(), state: await this.state(id) };
  }

  async start(who: Caller, id: string, body: z.output<typeof callStartSchema>) {
    const a = await this.access(who, id);
    const open = (a.c.status === 'CONFIRMED' && !!a.c.acceptedAt) || (a.c.status === 'COMPLETED' && a.side === 'doctor');
    if (!open) throw conflict('CALL_CLOSED', a.c.status === 'CONFIRMED' ? 'The call opens once the doctor accepts the patient' : 'This visit is over');
    const old = await this.state(id);
    if (old) {
      // Both pressed "call" together: join the one already ringing instead of crossing two calls.
      if (!old.liveAt && old.by !== a.side) return { callId: old.callId, answer: true as const };
      await this.finish(id, old, 'replaced', a.users);
    }
    const name = a.side === 'doctor' ? a.doctorName : a.patientName;
    const state: CallState = { callId: randomUUID(), by: a.side, from: body.peer, to: null, ringingAt: Date.now(), liveAt: null, name, video: body.video };
    await this.redis.set(stateKey(id), JSON.stringify(state), 'EX', RING_SECONDS);
    await this.publish(id, { type: 'ring', ...state });
    const peer = a.side === 'doctor' ? a.c.customerId : a.doctorUserId;
    const link = a.side === 'patient' ? `/doctor/bookings?id=${id}` : a.c.organizationId ? `/session/${id}` : `/doctors/bookings/${id}`;
    await this.alerts.push(peer, { type: 'call.ring', consultationId: id, from: name, link, video: body.video });
    void this.push.send([peer], { title: `${name} is calling`, body: body.video ? 'Tap to answer the video call' : 'Tap to answer the audio call', link, tag: `call-${id}` }, RING_SECONDS);
    return { callId: state.callId, answer: false as const };
  }

  async accept(who: Caller, id: string, body: z.output<typeof callRefSchema>) {
    const a = await this.access(who, id);
    const state = await this.state(id);
    if (!state || state.callId !== body.callId || state.by === a.side) throw conflict('CALL_OVER', 'This call has ended');
    // The first device to answer gets the call; the others stop ringing.
    if (!(await this.redis.set(`callanswer:${body.callId}`, body.peer, 'EX', MAX_CALL_SECONDS, 'NX'))) throw conflict('CALL_TAKEN', 'Answered on another device');
    const live: CallState = { ...state, to: body.peer, liveAt: Date.now() };
    await this.redis.set(stateKey(id), JSON.stringify(live), 'EX', MAX_CALL_SECONDS);
    await this.publish(id, { type: 'accepted', callId: live.callId, to: live.from, from: body.peer, liveAt: live.liveAt });
    await this.stopBanners(id, a.users);
    return { from: live.from, liveAt: live.liveAt };
  }

  /** Passes a WebRTC offer, answer or network candidate to the other device. Nothing is stored. */
  async signal(who: Caller, id: string, body: z.output<typeof callSignalSchema>) {
    await this.access(who, id);
    const state = await this.state(id);
    if (!state || state.callId !== body.callId) throw conflict('CALL_OVER', 'This call has ended');
    await this.publish(id, { type: 'signal', ...body });
    return { ok: true };
  }

  async hangup(who: Caller, id: string, body: z.output<typeof callRefSchema>) {
    const a = await this.access(who, id);
    const state = await this.state(id);
    if (state?.callId === body.callId) await this.finish(id, state, state.liveAt ? 'ended' : state.by === a.side ? 'cancelled' : 'declined', a.users);
    return { ok: true };
  }

  /** Answered or over: the "is calling you" banner goes from every other screen. */
  private stopBanners(id: string, users: string[]) {
    return Promise.all(users.map((u) => this.alerts.push(u, { type: 'call.over', consultationId: id })));
  }

  private async finish(id: string, state: CallState, reason: string, users: string[]) {
    // Both sides hang up at once: only the one that removes the state adds the talk time.
    const removed = await this.redis.del(stateKey(id));
    if (removed && state.liveAt) {
      const seconds = Math.min(MAX_CALL_SECONDS, Math.round((Date.now() - state.liveAt) / 1000));
      await this.prisma.consultation.update({ where: { id }, data: { callSeconds: { increment: seconds } } });
    }
    await this.publish(id, { type: 'ended', callId: state.callId, reason });
    if (!state.liveAt) await this.stopBanners(id, users);
  }
}

@Controller('calls')
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  @RequirePermission('self:read')
  @Post(':id/ticket')
  ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.calls.ticket({ userId: u.id }, id);
  }

  @RequirePermission('self:read')
  @Post(':id/start')
  start(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(callStartSchema)) body: z.output<typeof callStartSchema>) {
    return this.calls.start({ userId: u.id }, id, body);
  }

  @RequirePermission('self:read')
  @Post(':id/accept')
  accept(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(callRefSchema)) body: z.output<typeof callRefSchema>) {
    return this.calls.accept({ userId: u.id }, id, body);
  }

  @RequirePermission('self:read')
  @Post(':id/signal')
  signal(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(callSignalSchema)) body: z.output<typeof callSignalSchema>) {
    return this.calls.signal({ userId: u.id }, id, body);
  }

  @RequirePermission('self:read')
  @Post(':id/hangup')
  hangup(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(callRefSchema)) body: z.output<typeof callRefSchema>) {
    return this.calls.hangup({ userId: u.id }, id, body);
  }
}

/** The same call answered on the patient's own phone, opened from the chat QR code or the follow-up text message. */
@Public()
@Controller('guest/calls')
export class GuestCallsController {
  constructor(private readonly calls: CallsService) {}

  @Post(':id/ticket')
  ticket(@Param('id') id: string, @Query('t') t: string) {
    return this.calls.ticket({ token: t }, id);
  }

  @Post(':id/start')
  start(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(callStartSchema)) body: z.output<typeof callStartSchema>) {
    return this.calls.start({ token: t }, id, body);
  }

  @Post(':id/accept')
  accept(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(callRefSchema)) body: z.output<typeof callRefSchema>) {
    return this.calls.accept({ token: t }, id, body);
  }

  @Post(':id/signal')
  signal(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(callSignalSchema)) body: z.output<typeof callSignalSchema>) {
    return this.calls.signal({ token: t }, id, body);
  }

  @Post(':id/hangup')
  hangup(@Param('id') id: string, @Query('t') t: string, @Body(new ZodPipe(callRefSchema)) body: z.output<typeof callRefSchema>) {
    return this.calls.hangup({ token: t }, id, body);
  }
}
