import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import {
  badRequest, conflict, ENV, type Env, KIOSK_CODE_TTL_S, kioskCodeKey, kioskOpenCodeKey, kioskPhone, newKioskCode, notFound, PRISMA, REDIS, SessionService,
} from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import QRCode from 'qrcode';

/** Who can use a partner's portal: its people (admins and desk staff) and its kiosks. Used by the centre's admin and by BarakaBari's. */
@Injectable()
export class PartnerTeam {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
    private readonly sessions: SessionService,
  ) {}

  /** Admins first, then desk staff, then kiosks. A kiosk has no phone; it is either signed in on a device or not. */
  async list(orgId: string) {
    const rows = await this.prisma.user.findMany({
      where: { kioskOrgId: orgId, role: 'PARTNER' },
      select: { id: true, name: true, phone: true, partnerRole: true, isActive: true, createdAt: true },
      orderBy: [{ partnerRole: 'asc' }, { createdAt: 'asc' }],
    });
    const kiosks = rows.filter((r) => r.partnerRole === 'KIOSK').map((r) => r.id);
    // Each time a device renews its sign-in it gets a new token, so the newest live one says when it was last in use.
    const tokens = kiosks.length
      ? await this.prisma.refreshToken.groupBy({ by: ['userId'], where: { userId: { in: kiosks }, revokedAt: null, expiresAt: { gt: new Date() } }, _max: { createdAt: true } })
      : [];
    // A code nobody has used yet; it goes when a device uses it, which is how the admin's screen knows the device is ready.
    const open = kiosks.length ? await this.redis.mget(kiosks.map(kioskOpenCodeKey)) : [];
    const waiting = new Set(kiosks.filter((_, i) => open[i]));
    const seen = new Map(tokens.map((t) => [t.userId, t._max.createdAt]));
    return rows.map((r) => ({
      ...r, partnerRole: r.partnerRole ?? ('DESK' as const), phone: r.partnerRole === 'KIOSK' ? '' : r.phone,
      ...(r.partnerRole === 'KIOSK' ? { signedIn: seen.has(r.id), lastSeenAt: seen.get(r.id) ?? null, codeOpen: waiting.has(r.id) } : {}),
    }));
  }

  /** Refuses a phone that belongs to other staff or another centre. */
  async assertFree(phone: string, orgId?: string) {
    const existing = await this.prisma.user.findUnique({ where: { phone }, select: { id: true, role: true, kioskOrgId: true } });
    if (existing && !['CUSTOMER', 'PARTNER'].includes(existing.role)) throw conflict('PHONE_IN_USE', 'This phone number belongs to a staff account');
    if (existing?.kioskOrgId && existing.kioskOrgId !== orgId) throw conflict('KIOSK_ELSEWHERE', 'This phone already works at another partner');
    return existing;
  }

  /**
   * Makes a phone a member of a partner's team. A customer account is converted (its own bookings stay with it);
   * any other staff account is refused, so a doctor or admin can never be turned into desk staff by mistake.
   */
  async add(orgId: string, body: { phone: string; name: string; partnerRole: 'OWNER' | 'DESK' }, actorId: string) {
    const existing = await this.assertFree(body.phone, orgId);
    if (existing?.kioskOrgId) throw conflict('ALREADY_HERE', 'This phone is already on the team. Change their access from the list.');
    const user = await this.prisma.user.upsert({
      where: { phone: body.phone },
      update: { kioskOrgId: orgId, name: body.name, role: 'PARTNER', partnerRole: body.partnerRole, isActive: true },
      create: { phone: body.phone, name: body.name, role: 'PARTNER', partnerRole: body.partnerRole, kioskOrgId: orgId },
    });
    await this.log(actorId, 'organization.member.add', orgId, { userId: user.id, partnerRole: body.partnerRole });
    // The role is in the session token, so they sign in again with the new one.
    await this.sessions.revokeAllForUser(user.id);
    return user;
  }

  /** Renames anyone, or moves a person between admin and desk staff. */
  async update(orgId: string, userId: string, body: { name?: string | undefined; partnerRole?: 'OWNER' | 'DESK' | undefined }, actorId: string) {
    const m = await this.prisma.user.findFirst({ where: { id: userId, kioskOrgId: orgId, role: 'PARTNER' }, select: { partnerRole: true } });
    if (!m) throw notFound('Team member not found');
    if (body.partnerRole && m.partnerRole === 'KIOSK') throw badRequest('KIOSK', 'A kiosk cannot be given a person’s access');
    if (body.partnerRole && userId === actorId) throw badRequest('SELF', 'Ask another admin to change your own access');
    await this.prisma.user.update({ where: { id: userId }, data: { ...(body.name ? { name: body.name } : {}), ...(body.partnerRole ? { partnerRole: body.partnerRole } : {}) } });
    await this.log(actorId, 'organization.member.update', orgId, { userId, ...body });
  }

  /** Takes a person off the team (they become an ordinary patient again), or switches a kiosk off for good. */
  async remove(orgId: string, userId: string, actorId: string) {
    const m = await this.prisma.user.findFirst({ where: { id: userId, kioskOrgId: orgId, role: 'PARTNER' }, select: { partnerRole: true } });
    if (!m) throw notFound('Team member not found');
    const kiosk = m.partnerRole === 'KIOSK';
    await this.prisma.user.update({ where: { id: userId }, data: { kioskOrgId: null, partnerRole: null, ...(kiosk ? { isActive: false } : { role: 'CUSTOMER' as const }) } });
    if (kiosk) await this.dropCode(userId);
    await this.log(actorId, 'organization.member.remove', orgId, { userId, kiosk });
    await this.sessions.revokeAllForUser(userId);
  }

  async addKiosk(orgId: string, name: string, actorId: string) {
    const k = await this.prisma.user.create({ data: { phone: kioskPhone(), name, role: 'PARTNER', partnerRole: 'KIOSK', kioskOrgId: orgId } });
    await this.log(actorId, 'organization.kiosk.add', orgId, { userId: k.id });
    return this.issue(k);
  }

  /** The code is shown once, to the admin who asked for it. The kiosk's current device keeps working until it is used. */
  async kioskCode(orgId: string, userId: string, actorId: string) {
    const k = await this.prisma.user.findFirst({ where: { id: userId, kioskOrgId: orgId, partnerRole: 'KIOSK' }, select: { id: true, name: true } });
    if (!k) throw notFound('Kiosk not found');
    await this.log(actorId, 'organization.kiosk.code', orgId, { userId });
    return this.issue(k);
  }

  private async issue(k: { id: string; name: string }) {
    await this.dropCode(k.id);
    const code = newKioskCode();
    await this.redis.multi().set(kioskCodeKey(code), k.id, 'EX', KIOSK_CODE_TTL_S).set(kioskOpenCodeKey(k.id), kioskCodeKey(code), 'EX', KIOSK_CODE_TTL_S).exec();
    // Scanned with the tablet's camera instead of typed. After the #, so the code never reaches a server's logs.
    const url = `${this.env.STORE_URL.replace(/\/$/, '')}/login#kiosk=${code}`;
    return {
      kiosk: { id: k.id, name: k.name }, code, expiresAt: new Date(Date.now() + KIOSK_CODE_TTL_S * 1000),
      qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b1f33', light: '#ffffff' } }),
    };
  }

  private async dropCode(userId: string) {
    const open = await this.redis.getdel(kioskOpenCodeKey(userId));
    if (open) await this.redis.del(open);
  }

  private log(actorId: string, action: string, orgId: string, data: object) {
    return this.prisma.auditLog.create({ data: { actorId, action, entity: 'Organization', entityId: orgId, data } });
  }
}
