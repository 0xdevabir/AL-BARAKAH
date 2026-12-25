import { createECDH, hkdfSync } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Logger, Module, Post } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { pushSubscribeSchema, pushUnsubscribeSchema } from '@albarakah/contracts';
import { type AuthUser, badRequest, CurrentUser, ENV, type Env, PRISMA, RequirePermission, ZodPipe } from '@albarakah/nest-common';
import { sendNotification } from 'web-push';
import type { z } from 'zod';

/** The push services browsers really use. The address comes from the browser, so anything else could aim our server at an internal host. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
/** Devices kept per person, newest first. */
const MAX_DEVICES = 8;

export type PushMessage = { title: string; body: string; link: string; tag: string };

/**
 * The VAPID key pair identifies this server to the browsers' push services. It is derived from JWT_SECRET, so there
 * is nothing extra to configure; if the secret changes, browsers subscribe again the next time the portal is opened.
 */
export function vapidKeys(secret: string) {
  const ecdh = createECDH('prime256v1');
  // A 32-byte value outside the curve's range is a one-in-2^32 event; the counter covers it.
  for (let i = 0; ; i++) {
    const d = Buffer.from(hkdfSync('sha256', secret, 'albarakah', `web-push-vapid:v1:${i}`, 32));
    try {
      ecdh.setPrivateKey(d);
      return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: d.toString('base64url') };
    } catch { /* try the next one */ }
  }
}

/** Notifications that reach a phone or computer even when the portal is closed. */
@Injectable()
export class WebPush {
  private readonly log = new Logger('WebPush');
  private readonly keys: { publicKey: string; privateKey: string };
  readonly publicKey: string;

  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, @Inject(ENV) private readonly env: Env) {
    this.keys = vapidKeys(env.JWT_SECRET);
    this.publicKey = this.keys.publicKey;
  }

  /** Best effort and never throws. A device that unsubscribed is forgotten. */
  async send(userIds: string[], msg: PushMessage, ttlSeconds = 600) {
    if (!userIds.length) return 0;
    const subs = await this.prisma.pushSubscription.findMany({ where: { userId: { in: userIds }, user: { isActive: true } } });
    const results = await Promise.all(subs.map(async (s) => {
      try {
        await sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(msg),
          { TTL: ttlSeconds, urgency: 'high', timeout: 8_000, vapidDetails: { subject: this.env.STORE_URL.startsWith('https') ? this.env.STORE_URL : 'https://localhost', ...this.keys } },
        );
        return true;
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
        else this.log.warn(`Push failed (${code ?? 'network'})`);
        return false;
      }
    }));
    return results.filter(Boolean).length;
  }
}

@Controller('push')
export class PushController {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient, private readonly push: WebPush) {}

  @RequirePermission('self:read')
  @Get('key')
  key() {
    return { publicKey: this.push.publicKey };
  }

  @RequirePermission('self:read')
  @Post('subscribe')
  async subscribe(@CurrentUser() u: AuthUser, @Body(new ZodPipe(pushSubscribeSchema)) body: z.output<typeof pushSubscribeSchema>) {
    const url = new URL(body.endpoint);
    if (url.protocol !== 'https:' || !PUSH_HOSTS.some((h) => h.test(url.hostname))) throw badRequest('PUSH_ENDPOINT', 'This browser is not supported for notifications');
    const data = { userId: u.id, p256dh: body.keys.p256dh, auth: body.keys.auth };
    // A shared device belongs to whoever signed in last.
    await this.prisma.pushSubscription.upsert({ where: { endpoint: body.endpoint }, create: { endpoint: body.endpoint, ...data }, update: data });
    const old = await this.prisma.pushSubscription.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, skip: MAX_DEVICES, select: { id: true } });
    if (old.length) await this.prisma.pushSubscription.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    return { ok: true };
  }

  @RequirePermission('self:read')
  @Post('unsubscribe')
  async unsubscribe(@CurrentUser() u: AuthUser, @Body(new ZodPipe(pushUnsubscribeSchema)) body: z.output<typeof pushUnsubscribeSchema>) {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint: body.endpoint, userId: u.id } });
    return { ok: true };
  }
}

@Module({ controllers: [PushController], providers: [WebPush], exports: [WebPush] })
export class PushModule {}
