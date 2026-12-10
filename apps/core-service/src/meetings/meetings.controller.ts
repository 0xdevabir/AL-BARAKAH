import { randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Put, Query, Redirect } from '@nestjs/common';
import { meetingLinkSchema, meetingRescheduleSchema, meetingScheduleSchema, rxDraftSchema } from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import { AppError, type AuthUser, conflict, CurrentUser, ENV, type Env, notFound, PRISMA, Public, REDIS, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import type { z } from 'zod';
import { userChannel } from '../notifications/alerts.js';
import { GoogleCalendar } from './google-calendar.js';
import { MeetingsService } from './meetings.service.js';

/** A doctor may keep editing notes on a closed visit for this long, like prescription photos. */
const DRAFT_HOURS = 48;

@Controller()
export class MeetingsController {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
    private readonly meetings: MeetingsService,
    private readonly google: GoogleCalendar,
  ) {}

  private async doctorFor(userId: string) {
    const d = await this.prisma.doctor.findUnique({ where: { userId }, select: { id: true, googleEmail: true, googleConnectedAt: true, googleToken: true } });
    if (!d) throw notFound('Doctor profile not found');
    return d;
  }

  // ---- everyone signed in: live alerts and their calls ---------------------------------------

  /** A one-minute ticket for orders/events/stream on the user's own channel: call alerts and chat badges. */
  @RequirePermission('self:read')
  @Post('me/events/ticket')
  async eventsTicket(@CurrentUser() u: AuthUser) {
    const ticket = randomBytes(24).toString('base64url');
    await this.redis.set(`sse:${ticket}`, userChannel(u.id), 'EX', 60);
    return { ticket };
  }

  @RequirePermission('self:read')
  @Get('me/meetings')
  myMeetings(@CurrentUser() u: AuthUser, @Query('scope') scope?: string) {
    return this.meetings.forUser(u.id, scope === 'past' ? 'past' : 'upcoming');
  }

  // ---- doctor: Google account ----------------------------------------------------------------

  @RequirePermission('doctor:work')
  @Get('doctor/google')
  async googleStatus(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    return { configured: this.google.configured, connected: !!d.googleToken, email: d.googleEmail, connectedAt: d.googleConnectedAt };
  }

  @RequirePermission('doctor:work')
  @Post('doctor/google/connect')
  async googleConnect(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    return { url: await this.google.authUrl(d.id) };
  }

  @RequirePermission('doctor:work')
  @Delete('doctor/google')
  async googleDisconnect(@CurrentUser() u: AuthUser) {
    const d = await this.doctorFor(u.id);
    await this.google.disconnect(d.id);
    return { connected: false };
  }

  /** Google sends the doctor's browser here after the consent page; it goes back to their profile either way. */
  @Public()
  @Get('integrations/google/callback')
  @Redirect()
  async googleCallback(@Query('code') code?: string, @Query('state') state?: string, @Query('error') error?: string) {
    const back = `${this.env.STAFF_URL.replace(/\/$/, '')}/doctor/profile`;
    if (error || !code || !state) return { url: `${back}?google=${encodeURIComponent(error ?? 'cancelled')}`, statusCode: 302 };
    try {
      await this.google.finish(code, state);
      return { url: `${back}?google=connected`, statusCode: 302 };
    } catch (err) {
      const reason = err instanceof AppError ? err.code : 'failed';
      return { url: `${back}?google=${encodeURIComponent(reason)}`, statusCode: 302 };
    }
  }

  // ---- doctor: calls -------------------------------------------------------------------------

  @RequirePermission('doctor:work')
  @Get('doctor/meetings')
  async doctorMeetings(@CurrentUser() u: AuthUser, @Query('scope') scope?: string) {
    return this.meetings.forUser(u.id, scope === 'past' ? 'past' : 'upcoming');
  }

  @RequirePermission('doctor:work')
  @Get('doctor/bookings/:id/meetings')
  async bookingMeetings(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    if (!(await this.prisma.consultation.count({ where: { id, doctorId: d.id } }))) throw notFound('Booking not found');
    return this.meetings.forConsultation(id);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/bookings/:id/meetings')
  async schedule(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(meetingScheduleSchema)) body: z.output<typeof meetingScheduleSchema>) {
    const d = await this.doctorFor(u.id);
    return this.meetings.schedule(d.id, id, body);
  }

  @RequirePermission('doctor:work')
  @Patch('doctor/meetings/:id')
  async reschedule(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(meetingRescheduleSchema)) body: z.output<typeof meetingRescheduleSchema>) {
    const d = await this.doctorFor(u.id);
    return this.meetings.reschedule(d.id, id, body);
  }

  @RequirePermission('doctor:work')
  @Put('doctor/meetings/:id/link')
  async bindLink(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(meetingLinkSchema)) body: z.output<typeof meetingLinkSchema>) {
    const d = await this.doctorFor(u.id);
    return this.meetings.bindLink(d.id, id, body);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/meetings/:id/start')
  async start(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    return this.meetings.start(d.id, id);
  }

  @RequirePermission('doctor:work')
  @Post('doctor/meetings/:id/end')
  async end(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    return this.meetings.end(d.id, id);
  }

  @RequirePermission('doctor:work')
  @Delete('doctor/meetings/:id')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    return this.meetings.cancel(d.id, id);
  }

  // ---- doctor: the floating note taker's draft -----------------------------------------------

  /** Saved every few seconds while the doctor types, so a closed laptop or a second device loses nothing. */
  @RequirePermission('doctor:work')
  @Put('doctor/bookings/:id/draft')
  async saveDraft(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rxDraftSchema)) body: z.output<typeof rxDraftSchema>) {
    const d = await this.doctorFor(u.id);
    const c = await this.prisma.consultation.findFirst({ where: { id, doctorId: d.id }, select: { status: true, updatedAt: true, rxDraft: true } });
    if (!c) throw notFound('Booking not found');
    const open = c.status === 'CONFIRMED' || (c.status === 'COMPLETED' && Date.now() - c.updatedAt.getTime() < DRAFT_HOURS * 3_600_000);
    if (!open) throw conflict('BOOKING_CLOSED', 'This visit is closed; notes can no longer be changed');
    const prev = (c.rxDraft ?? {}) as { rx?: unknown };
    // Once the visit is completed the prescription is final; only the private notes keep changing.
    const rx = c.status === 'CONFIRMED' ? body.rx ?? prev.rx : prev.rx;
    const savedAt = new Date();
    await this.prisma.consultation.update({
      where: { id },
      data: { rxDraft: { notes: body.notes, ...(rx ? { rx } : {}), savedAt: savedAt.toISOString() }, ...(c.status === 'COMPLETED' ? { notes: body.notes || null } : {}) },
    });
    return { savedAt };
  }

  @RequirePermission('doctor:work')
  @Get('doctor/bookings/:id/draft')
  async draft(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const d = await this.doctorFor(u.id);
    const c = await this.prisma.consultation.findFirst({ where: { id, doctorId: d.id }, select: { rxDraft: true, notes: true } });
    if (!c) throw notFound('Booking not found');
    const draft = (c.rxDraft ?? null) as { notes?: string; rx?: unknown; savedAt?: string } | null;
    return { notes: draft?.notes ?? c.notes ?? '', rx: draft?.rx ?? null, savedAt: draft?.savedAt ?? null };
  }
}
