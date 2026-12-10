import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { conflict, ENV, type Env, PRISMA, REDIS } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
/** Only what is needed: who the account is, and creating events (with Meet links) on its calendar. */
const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/calendar.events'];
const STATE_TTL = 600;

export interface CalendarEventInput {
  summary: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  /** Google emails each attendee an invitation with the Meet link, and reminds them. */
  attendees: string[];
}

/**
 * A doctor's own Google account: OAuth connect, then Calendar events that each come with a fresh Meet link.
 * The refresh token is kept AES-GCM encrypted; access tokens live only in Redis for their hour.
 */
@Injectable()
export class GoogleCalendar {
  private readonly log = new Logger('GoogleCalendar');
  private readonly key: Buffer;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    // A key of its own, derived so a leak of one encrypted column says nothing about the other.
    this.key = createHash('sha256').update(`google-oauth:${env.TOTP_ENCRYPTION_KEY}`).digest();
  }

  get configured() {
    return !!(this.env.GOOGLE_CLIENT_ID && this.env.GOOGLE_CLIENT_SECRET);
  }

  get redirectUri() {
    return this.env.GOOGLE_REDIRECT_URI ?? `${this.env.PUBLIC_API_BASE.replace(/\/$/, '')}/integrations/google/callback`;
  }

  /** The consent page link. The state is one-use and names the doctor, so the callback needs no session. */
  async authUrl(doctorId: string) {
    if (!this.configured) throw conflict('GOOGLE_NOT_CONFIGURED', 'Google sign-in is not set up yet. Ask an admin to add the Google client keys.');
    const state = randomBytes(24).toString('base64url');
    await this.redis.set(`gauth:${state}`, doctorId, 'EX', STATE_TTL);
    const q = new URLSearchParams({
      client_id: this.env.GOOGLE_CLIENT_ID!,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      // Always ask, so Google returns a refresh token even when the doctor connected before.
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    });
    return `${AUTH_URL}?${q}`;
  }

  /** Finishes the OAuth dance; returns the doctor id the state was issued for. */
  async finish(code: string, state: string) {
    const doctorId = await this.redis.getdel(`gauth:${state}`);
    if (!doctorId) throw conflict('GOOGLE_STATE', 'That Google sign-in link has expired. Please try connecting again.');
    const tok = await this.tokenCall({ code, grant_type: 'authorization_code', redirect_uri: this.redirectUri });
    if (!tok.refresh_token) throw conflict('GOOGLE_NO_REFRESH', 'Google did not grant offline access. Please try again and allow calendar access.');
    const scopes = String(tok.scope ?? '').split(' ');
    if (!scopes.includes('https://www.googleapis.com/auth/calendar.events')) {
      throw conflict('GOOGLE_SCOPE', 'Calendar access was not allowed. Connect again and tick the calendar permission.');
    }
    const email = emailFromIdToken(tok.id_token) ?? null;
    await this.prisma.doctor.update({
      where: { id: doctorId },
      data: { googleToken: this.encrypt(tok.refresh_token), googleEmail: email, googleConnectedAt: new Date() },
    });
    await this.redis.set(`gtok:${doctorId}`, tok.access_token, 'EX', Math.max(60, Number(tok.expires_in ?? 3600) - 120));
    return doctorId;
  }

  async disconnect(doctorId: string) {
    const d = await this.prisma.doctor.findUnique({ where: { id: doctorId }, select: { googleToken: true } });
    if (d?.googleToken) {
      // Revoking is a courtesy; the token is forgotten here either way.
      await fetch(`${REVOKE_URL}?token=${encodeURIComponent(this.decrypt(d.googleToken))}`, { method: 'POST' }).catch(() => undefined);
    }
    await this.redis.del(`gtok:${doctorId}`);
    await this.prisma.doctor.update({ where: { id: doctorId }, data: { googleToken: null, googleEmail: null, googleConnectedAt: null } });
  }

  /** Creates the event with a new Meet conference; Google sends the invitations. */
  async createEvent(doctorId: string, input: CalendarEventInput) {
    const res = await this.call(doctorId, `${EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`, {
      method: 'POST',
      body: JSON.stringify({
        ...eventBody(input),
        conferenceData: { createRequest: { requestId: randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
      }),
    });
    let meetUrl: string | undefined = res.hangoutLink ?? meetEntry(res);
    // Meet creation is usually instant but may still be pending on the first response.
    for (let i = 0; !meetUrl && i < 3; i++) {
      await new Promise((r) => setTimeout(r, 700));
      const again = await this.call(doctorId, `${EVENTS_URL}/${encodeURIComponent(res.id)}`, { method: 'GET' });
      meetUrl = again.hangoutLink ?? meetEntry(again);
    }
    if (!meetUrl) throw conflict('GOOGLE_MEET_PENDING', 'Google created the event but not the Meet link yet. Please try again.');
    return { eventId: String(res.id), meetUrl };
  }

  async moveEvent(doctorId: string, eventId: string, input: CalendarEventInput) {
    await this.call(doctorId, `${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'PATCH', body: JSON.stringify(eventBody(input)) });
  }

  async cancelEvent(doctorId: string, eventId: string) {
    await this.call(doctorId, `${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE' }).catch((err) => {
      this.log.warn(`Could not delete calendar event ${eventId}: ${err}`);
    });
  }

  // ---- internals ------------------------------------------------------------------------------

  private async accessToken(doctorId: string): Promise<string> {
    const cached = await this.redis.get(`gtok:${doctorId}`);
    if (cached) return cached;
    const d = await this.prisma.doctor.findUnique({ where: { id: doctorId }, select: { googleToken: true } });
    if (!d?.googleToken) throw conflict('GOOGLE_NOT_CONNECTED', 'Connect your Google account in Profile first');
    try {
      const tok = await this.tokenCall({ refresh_token: this.decrypt(d.googleToken), grant_type: 'refresh_token' });
      await this.redis.set(`gtok:${doctorId}`, tok.access_token, 'EX', Math.max(60, Number(tok.expires_in ?? 3600) - 120));
      return tok.access_token;
    } catch (err) {
      // The doctor revoked access in their Google account: forget it so the portal asks them to reconnect.
      if (String(err).includes('invalid_grant')) {
        await this.prisma.doctor.update({ where: { id: doctorId }, data: { googleToken: null, googleConnectedAt: null } });
        throw conflict('GOOGLE_NOT_CONNECTED', 'Your Google account was disconnected. Connect it again in Profile.');
      }
      throw err;
    }
  }

  private async call(doctorId: string, url: string, init: RequestInit): Promise<GoogleEvent> {
    const token = await this.accessToken(doctorId);
    const res = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401) await this.redis.del(`gtok:${doctorId}`);
    if (res.status === 204 || res.status === 410) return { id: '' };
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      this.log.warn(`Google ${init.method} ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
      throw conflict('GOOGLE_ERROR', 'Google Calendar did not accept the request. Please try again, or reconnect Google in Profile.');
    }
    return body as GoogleEvent;
  }

  private async tokenCall(params: Record<string, string>) {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.env.GOOGLE_CLIENT_ID!, client_secret: this.env.GOOGLE_CLIENT_SECRET!, ...params }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string; id_token?: string; error?: string };
    if (!res.ok || !body.access_token) throw new Error(`Google token error: ${body.error ?? res.status}`);
    return body;
  }

  private encrypt(plain: string) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
  }

  private decrypt(blob: string) {
    const [iv, tag, data] = blob.split('.').map((p) => Buffer.from(p, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', this.key, iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(data!), d.final()]).toString('utf8');
  }
}

function eventBody(i: CalendarEventInput) {
  return {
    summary: i.summary,
    description: i.description,
    start: { dateTime: i.startsAt.toISOString(), timeZone: 'Asia/Dhaka' },
    end: { dateTime: i.endsAt.toISOString(), timeZone: 'Asia/Dhaka' },
    attendees: i.attendees.map((email) => ({ email })),
    // Patients may join before the doctor; nobody outside the invite needs to knock.
    guestsCanInviteOthers: false,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 10 }, { method: 'email', minutes: 60 }] },
  };
}

interface GoogleEvent { id: string; hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] } }

function meetEntry(e: GoogleEvent) {
  return e.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri;
}

/** The id token came straight from Google over TLS, so its payload is read without re-verifying the signature. */
function emailFromIdToken(idToken?: string): string | undefined {
  if (!idToken) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: string };
    return payload.email;
  } catch {
    return undefined;
  }
}
