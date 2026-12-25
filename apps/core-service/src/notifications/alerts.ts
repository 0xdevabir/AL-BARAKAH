import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import type { PrismaClient } from '@albarakah/database';
import { ENV, type Env, MailService, PRISMA, REDIS } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import { notify } from './notify.js';

/** Every signed-in portal listens here (orders/events/stream with a /me/events ticket). */
export const userChannel = (userId: string) => `user:${userId}`;

/** What a portal is told live; it shows a banner or refetches, the inbox row is the durable copy. */
export type UserEvent =
  | { type: 'meeting.scheduled' | 'meeting.reminder' | 'meeting.live' | 'meeting.changed' | 'meeting.link' | 'meeting.cancelled'; meetingId: string; consultationId: string; title: string; startsAt: string }
  | { type: 'chat.message'; consultationId: string; from: string; preview: string }
  | { type: 'call.ring'; consultationId: string; from: string; link: string; video: boolean }
  | { type: 'call.over'; consultationId: string };

export interface Alert {
  userId: string;
  kind: string;
  title: string;
  body?: string;
  /** The in-app page the inbox row opens. */
  link?: string;
  /** Pushed live to the user's open portals. */
  event?: UserEvent;
  /** Also texted; keep it short, one SMS is 160 characters. */
  sms?: { to: string; text: string };
  /** Also emailed when the address is known. */
  email?: { to: string | null | undefined; subject: string; text: string };
}

/**
 * One alert, every channel: inbox row, live push, SMS and email. Each channel is best-effort and independent,
 * so an SMS gateway outage never stops the inbox row, and none of them can undo the change that caused it.
 */
@Injectable()
export class Alerts implements OnModuleDestroy {
  private readonly log = new Logger('Alerts');
  private readonly sms: Queue;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) env: Env,
    private readonly mail: MailService,
  ) {
    const u = new URL(env.REDIS_URL);
    // The auth service's SMS worker drains this queue, with retries and the admin SMS log.
    this.sms = new Queue('sms', {
      connection: { host: u.hostname, port: Number(u.port || 6379), password: u.password || undefined, maxRetriesPerRequest: null, connectTimeout: 5_000 },
    });
  }

  async send(alerts: Alert[]) {
    if (!alerts.length) return;
    await notify(this.prisma, alerts.map(({ userId, kind, title, body, link }) => ({ userId, kind, title, body, link })));
    await Promise.all(alerts.map(async (a) => {
      if (a.event) await this.push(a.userId, a.event);
      if (a.sms?.to) {
        await this.sms.add('send', { to: a.sms.to, text: a.sms.text }, { attempts: 4, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 })
          .catch((err) => this.log.warn(`SMS not queued: ${err}`));
      }
      if (a.email?.to) await this.mail.send(a.email.to, a.email.subject, a.email.text).catch(() => undefined);
    }));
  }

  /** A live event only, with no inbox row: typing, read receipts, a new chat line in an open window. */
  push(userId: string, event: UserEvent) {
    return this.redis.publish(userChannel(userId), JSON.stringify(event)).catch(() => 0);
  }

  onModuleDestroy() {
    return this.sms.close();
  }
}
