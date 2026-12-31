import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import type { Role } from '@albarakah/contracts';
import { authenticator } from 'otplib';
import { AppError, badRequest, conflict, unauthorized } from '@albarakah/nest-common';
import { PRISMA } from '@albarakah/nest-common';
import { type AuthUser, SessionService, TokenService } from '@albarakah/nest-common';
import { ENV, type Env } from '@albarakah/nest-common';
import { MailService } from '@albarakah/nest-common';
import type { Redis } from 'ioredis';
import { kioskCodeKey, kioskOpenCodeKey, REDIS } from '@albarakah/nest-common';
import { SmsService } from '../notifications/sms.service.js';

const OTP_TTL_MS = 5 * 60_000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_WINDOW = 3;
const OTP_WINDOW_MS = 10 * 60_000;
const REFRESH_TTL_MS = 30 * 24 * 3_600_000;
const REUSE_GRACE_MS = 20_000;

/** Must match the accounts in packages/database/src/seed.ts. */
export const DEMO_PHONES = {
  CUSTOMER: '+8801700000004',
  ADMIN: '+8801700000001',
  RIDER: '+8801700000002',
  DOCTOR: '+8801700000003',
  PARTNER: '+8801700000005',
  /** Desk staff at the demo centre. */
  DESK: '+8801700000006',
  /** A shared device at the demo centre: an account with a name instead of a number. */
  KIOSK: 'kiosk:demo',
} as const;

/** Demo roles that may sign in. The demo admin skips TOTP, so production also needs DEMO_ADMIN to be on. */
export const demoRoles = (env: Pick<Env, 'NODE_ENV' | 'DEMO_ADMIN'>) =>
  (Object.keys(DEMO_PHONES) as (keyof typeof DEMO_PHONES)[]).filter((r) => r !== 'ADMIN' || env.NODE_ENV !== 'production' || env.DEMO_ADMIN);

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

const LOGIN_MAX_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60_000;

// scrypt N=2^15, r=8, p=1: about 32 MiB and tens of milliseconds per hash.
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: typeof SCRYPT) => Promise<Buffer>;

/** Stored as scrypt$N$r$p$salt$hash so the cost can be raised later without breaking old hashes. */
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password.normalize('NFKC'), salt, 32, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), hash.toString('base64')].join('$');
}

async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(got, want);
}

/** Checked against when the phone has no password, so a miss takes as long as a hit. */
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));

export interface Session {
  accessToken: string;
  refreshToken: string;
  user: { id: string; phone: string; email: string | null; name: string; role: Role; totpEnabled: boolean; mfa: boolean };
}

@Injectable()
export class AuthService {
  private readonly totpKey: Buffer;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(ENV) private readonly env: Env,
    private readonly tokens: TokenService,
    private readonly sms: SmsService,
    private readonly mail: MailService,
    private readonly sessions: SessionService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.totpKey = createHash('sha256').update(env.TOTP_ENCRYPTION_KEY).digest();
  }

  private hashOtp(phone: string, code: string) {
    return createHmac('sha256', this.env.OTP_PEPPER).update(`${phone}:${code}`).digest('hex');
  }

  /**
   * 'register': the number must not already have a password (new customers, and staff an admin added).
   * 'reset': the number must belong to an account.
   */
  async requestAccountOtp(phone: string, purpose: 'register' | 'reset'): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { phone }, select: { passwordHash: true, isActive: true } });
    if (purpose === 'register' && user?.passwordHash) {
      throw conflict('ALREADY_REGISTERED', 'This number already has an account. Sign in, or use Forgot password.');
    }
    if (purpose === 'reset' && !user) {
      throw new AppError(404, 'NO_ACCOUNT', 'No account uses this number. Create an account instead.');
    }
    if (user && !user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    await this.requestOtp(phone);
  }

  async requestOtp(phone: string): Promise<void> {
    const since = new Date(Date.now() - OTP_WINDOW_MS);
    const recent = await this.prisma.otpCode.count({ where: { phone, createdAt: { gte: since } } });
    if (recent >= OTP_MAX_PER_WINDOW) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many codes requested. Please try again in a few minutes.');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.otpCode.create({
      data: { phone, codeHash: this.hashOtp(phone, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });
    // BulkSMSBD requires exactly this wording for OTP messages.
    await this.sms.send(phone, `Your BarakaBari OTP is ${code}`);
  }

  /** Checks and burns the latest SMS code for this phone. Throws OTP_INVALID on any mismatch. */
  private async consumeOtp(phone: string, code: string): Promise<void> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    const invalid = () => badRequest('OTP_INVALID', 'That code is incorrect or has expired');
    if (!otp) throw invalid();
    // The attempt is counted atomically first, so parallel guesses cannot exceed the limit.
    const counted = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, attempts: { lt: OTP_MAX_ATTEMPTS }, consumedAt: null },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) throw invalid();
    const a = Buffer.from(otp.codeHash, 'hex');
    const b = Buffer.from(this.hashOtp(phone, code), 'hex');
    if (!timingSafeEqual(a, b)) throw invalid();
    const consumed = await this.prisma.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (consumed.count === 0) throw invalid();
  }

  /** Phone + password. A run of wrong passwords locks password sign-in for a while; Forgot password still works. */
  async login(phone: string, password: string): Promise<Session> {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    const wrong = () => badRequest('INVALID_CREDENTIALS', 'Wrong mobile number or password');
    if (!user?.passwordHash) {
      await checkPassword(password, await DUMMY_HASH);
      if (user) throw badRequest('NO_PASSWORD', 'This number has no password yet. Verify it with a code to set one.');
      throw wrong();
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(429, 'LOGIN_LOCKED', 'Too many wrong passwords. Try again in 15 minutes, or reset your password.');
    }
    if (!(await checkPassword(password, user.passwordHash))) {
      const failed = await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: { increment: 1 } },
        select: { failedLogins: true },
      });
      if (failed.failedLogins >= LOGIN_MAX_FAILURES) {
        await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOGIN_LOCK_MS) } });
      }
      throw wrong();
    }
    if (!user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    if (user.failedLogins || user.lockedUntil) {
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
    return this.issue(user.id, false, randomBytes(16).toString('hex'));
  }

  /**
   * First-time verification: the SMS code proves the number, then the password is set.
   * Also how staff an admin added (who have no password yet) claim their account.
   */
  async register(phone: string, code: string, password: string, name?: string): Promise<Session> {
    const existing = await this.prisma.user.findUnique({ where: { phone }, select: { passwordHash: true } });
    if (existing?.passwordHash) throw conflict('ALREADY_REGISTERED', 'This number already has an account. Sign in, or use Forgot password.');
    await this.consumeOtp(phone, code);
    const passwordHash = await hashPassword(password);
    const user = await this.prisma.user.upsert({
      where: { phone },
      update: {},
      create: { phone, name: name ?? '', role: 'CUSTOMER', passwordHash },
    });
    if (!user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    // Only set when still empty, so two racing sign-ups cannot overwrite each other's password.
    const claimed = await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ passwordHash: null }, { passwordHash }] },
      data: { passwordHash, ...(name && !user.name ? { name } : {}) },
    });
    if (claimed.count === 0) throw conflict('ALREADY_REGISTERED', 'This number already has an account. Sign in, or use Forgot password.');
    return this.issue(user.id, false, randomBytes(16).toString('hex'));
  }

  /** Forgot password: the SMS code proves the number. Every other session is signed out. */
  async resetPassword(phone: string, code: string, password: string): Promise<Session> {
    const user = await this.prisma.user.findUnique({ where: { phone } });
    if (!user) throw new AppError(404, 'NO_ACCOUNT', 'No account uses this number. Create an account instead.');
    await this.consumeOtp(phone, code);
    if (!user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null },
    });
    await this.sessions.revokeAllForUser(user.id);
    return this.issue(user.id, false, randomBytes(16).toString('hex'));
  }

  /** Signs a shared device in with the code from its centre's admin. A kiosk is one device: the previous one is signed out. */
  async pairKiosk(code: string): Promise<Session> {
    const userId = await this.redis.getdel(kioskCodeKey(code));
    const user = userId ? await this.prisma.user.findFirst({ where: { id: userId, partnerRole: 'KIOSK', kioskOrgId: { not: null }, isActive: true } }) : null;
    if (!user) throw badRequest('KIOSK_CODE', 'This code is wrong or has run out. Ask your centre’s admin for a new one.');
    await this.redis.del(kioskOpenCodeKey(user.id));
    await this.sessions.revokeAllForUser(user.id);
    await this.prisma.auditLog.create({ data: { actorId: user.id, action: 'organization.kiosk.pair', entity: 'Organization', entityId: user.kioskOrgId! } });
    return this.issue(user.id, false, randomBytes(16).toString('hex'));
  }

  /** The demo accounts that exist in this database, in the order the buttons are shown. */
  async demoAccounts(): Promise<string[]> {
    const roles = demoRoles(this.env);
    const rows = await this.prisma.user.findMany({ where: { phone: { in: roles.map((r) => DEMO_PHONES[r]) }, isActive: true }, select: { phone: true } });
    return roles.filter((r) => rows.some((x) => x.phone === DEMO_PHONES[r]));
  }

  /** Email login still binds a phone — every account needs a number for delivery and SMS alerts. */
  async requestEmailOtp(email: string, phone: string): Promise<void> {
    const since = new Date(Date.now() - OTP_WINDOW_MS);
    const recent = await this.prisma.otpCode.count({ where: { phone: email, createdAt: { gte: since } } });
    if (recent >= OTP_MAX_PER_WINDOW) throw new AppError(429, 'OTP_RATE_LIMITED', 'Too many codes requested. Please try again in a few minutes.');
    const byEmail = await this.prisma.user.findUnique({ where: { email } });
    const byPhone = await this.prisma.user.findUnique({ where: { phone } });
    if (byEmail && byEmail.phone !== phone) {
      throw badRequest('EMAIL_IN_USE', 'This email is already linked to a different mobile number');
    }
    if (byPhone?.email && byPhone.email !== email) {
      throw badRequest('PHONE_IN_USE', 'This mobile number is already linked to a different email');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // OtpCode.phone stores the destination key for both SMS and email codes.
    await this.prisma.otpCode.create({
      data: { phone: email, codeHash: this.hashOtp(email, code), expiresAt: new Date(Date.now() + OTP_TTL_MS) },
    });
    await this.mail.send(email, 'Your BarakaBari verification code', `Your BarakaBari verification code is ${code}. It expires in 5 minutes.`);
  }

  async verifyEmailOtp(email: string, phone: string, code: string, name?: string): Promise<Session> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phone: email, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    const invalid = () => badRequest('OTP_INVALID', 'That code is incorrect or has expired');
    if (!otp) throw invalid();
    const counted = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, attempts: { lt: OTP_MAX_ATTEMPTS }, consumedAt: null },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) throw invalid();
    const a = Buffer.from(otp.codeHash, 'hex');
    const b = Buffer.from(this.hashOtp(email, code), 'hex');
    if (!timingSafeEqual(a, b)) throw invalid();
    const consumed = await this.prisma.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (consumed.count === 0) throw invalid();

    const byEmail = await this.prisma.user.findUnique({ where: { email } });
    const byPhone = await this.prisma.user.findUnique({ where: { phone } });
    if (byEmail && byPhone && byEmail.id !== byPhone.id) {
      throw badRequest('ACCOUNT_CONFLICT', 'This email and mobile number belong to different accounts');
    }
    if (byEmail && byEmail.phone !== phone) {
      throw badRequest('EMAIL_IN_USE', 'This email is already linked to a different mobile number');
    }
    if (byPhone?.email && byPhone.email !== email) {
      throw badRequest('PHONE_IN_USE', 'This mobile number is already linked to a different email');
    }

    const user = byPhone
      ? await this.prisma.user.update({
          where: { id: byPhone.id },
          data: {
            email,
            ...(name && !byPhone.name ? { name } : {}),
          },
        })
      : await this.prisma.user.create({
          data: { phone, email, name: name ?? '', role: 'CUSTOMER' },
        });
    if (!user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    return this.issue(user.id, false, randomBytes(16).toString('hex'));
  }

  // ---- doctor invitations: the emailed link proves the address, the SMS code binds the login phone ----

  private async liveInvite(token: string) {
    const inv = await this.prisma.doctorInvite.findUnique({
      where: { tokenHash: sha256(token) },
      include: { invitedBy: { select: { name: true } } },
    });
    if (!inv || inv.revokedAt) throw new AppError(404, 'INVITE_INVALID', 'This invitation link is not valid. Ask the BarakaBari team for a new one.');
    if (inv.acceptedAt) throw new AppError(410, 'INVITE_USED', 'This invitation has already been used. Sign in with your mobile number instead.');
    if (inv.expiresAt < new Date()) throw new AppError(410, 'INVITE_EXPIRED', 'This invitation has expired. Ask the BarakaBari team to send a new one.');
    return inv;
  }

  async inviteInfo(token: string) {
    const inv = await this.liveInvite(token);
    return {
      name: inv.name, email: inv.email, bmdcNo: inv.bmdcNo, specialty: inv.specialty, feePoisha: inv.feePoisha,
      channels: inv.channels, expiresAt: inv.expiresAt, invitedBy: inv.invitedBy.name,
    };
  }

  /** A doctor's login phone may be a customer account (it is upgraded) but never another staff account. */
  private async assertPhoneFreeForDoctor(phone: string) {
    const u = await this.prisma.user.findUnique({ where: { phone } });
    if (u && u.role !== 'CUSTOMER') throw conflict('PHONE_IN_USE', 'This number already belongs to a staff account. Use a different number.');
    if (u && !u.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
  }

  async requestInviteOtp(token: string, phone: string): Promise<void> {
    await this.liveInvite(token);
    await this.assertPhoneFreeForDoctor(phone);
    await this.requestOtp(phone);
  }

  async acceptInvite(token: string, phone: string, code: string, password: string): Promise<Session> {
    const inv = await this.liveInvite(token);
    await this.assertPhoneFreeForDoctor(phone);
    await this.consumeOtp(phone, code);
    // The SMS code just proved the number, so the doctor's chosen password replaces any old customer one.
    const passwordHash = await hashPassword(password);
    const emailOwner = await this.prisma.user.findUnique({ where: { email: inv.email } });

    const userId = await this.prisma.$transaction(async (tx) => {
      // Claiming first means two tabs racing on one link create one account.
      const claimed = await tx.doctorInvite.updateMany({ where: { id: inv.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() } });
      if (claimed.count === 0) throw new AppError(410, 'INVITE_USED', 'This invitation has already been used. Sign in with your mobile number instead.');
      if (await tx.doctor.findUnique({ where: { bmdcNo: inv.bmdcNo } })) throw conflict('BMDC_IN_USE', 'This BMDC number is already registered. Contact the BarakaBari team.');
      const existing = await tx.user.findUnique({ where: { phone } });
      if (existing && existing.role !== 'CUSTOMER') throw conflict('PHONE_IN_USE', 'This number already belongs to a staff account. Use a different number.');
      // The invite email becomes the account email unless another account already owns it.
      const email = !emailOwner || emailOwner.phone === phone ? inv.email : undefined;
      const user = existing
        ? await tx.user.update({ where: { id: existing.id }, data: { role: 'DOCTOR', name: inv.name, passwordHash, failedLogins: 0, lockedUntil: null, ...(email && !existing.email ? { email } : {}) } })
        : await tx.user.create({ data: { phone, name: inv.name, role: 'DOCTOR', passwordHash, ...(email ? { email } : {}) } });
      const doctor = await tx.doctor.create({
        data: {
          userId: user.id, bmdcNo: inv.bmdcNo, specialty: inv.specialty, feePoisha: inv.feePoisha, channels: inv.channels, tier: inv.tier,
          languages: ['Bangla', 'English'], whatsapp: inv.channels.includes('WHATSAPP') ? phone : null,
        },
      });
      await tx.doctorInvite.update({ where: { id: inv.id }, data: { doctorId: doctor.id } });
      await tx.auditLog.create({ data: { actorId: user.id, action: 'doctor.invite.accept', entity: 'Doctor', entityId: doctor.id } });
      return user.id;
    });
    // A customer session from before the upgrade carries the old role.
    await this.sessions.revokeAllForUser(userId);
    return this.issue(userId, false, randomBytes(16).toString('hex'));
  }

  /** Only reachable when DEMO_LOGIN is on. The demo admin skips TOTP so testers get straight in. */
  async demoLogin(role: keyof typeof DEMO_PHONES): Promise<Session> {
    const user = await this.prisma.user.findFirst({ where: { phone: DEMO_PHONES[role], role: role === 'KIOSK' || role === 'DESK' ? 'PARTNER' : role, isActive: true } });
    if (!user) throw new AppError(404, 'DEMO_ACCOUNT_MISSING', 'Demo account not found. Run pnpm db:seed first.');
    return this.issue(user.id, role === 'ADMIN', randomBytes(16).toString('hex'));
  }

  private async issue(userId: string, mfa: boolean, familyId: string, db: Pick<PrismaClient, 'user' | 'refreshToken'> = this.prisma): Promise<Session> {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    const refreshToken = randomBytes(48).toString('base64url');
    await db.refreshToken.create({
      data: { userId, tokenHash: sha256(refreshToken), familyId, mfa, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    });
    const auth: AuthUser = { id: user.id, role: user.role, mfa };
    return {
      accessToken: await this.tokens.sign(auth),
      refreshToken,
      user: { id: user.id, phone: user.phone, email: user.email, name: user.name, role: user.role, totpEnabled: user.totpEnabled, mfa },
    };
  }

  /** Rotates the token. Presenting an already-used token means theft, so that whole login is revoked. */
  async refresh(token: string): Promise<Session> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
    if (!row || row.expiresAt < new Date()) throw unauthorized('Your session has expired');
    if (!row.user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', 'This account has been disabled');
    // Spending the old token and issuing the new one happen together, so a second tab never sees a login with neither.
    const next = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.refreshToken.updateMany({ where: { id: row.id, revokedAt: null }, data: { revokedAt: new Date() } });
      return claimed.count ? this.issue(row.userId, row.mfa, row.familyId, tx) : null;
    });
    if (next) return next;
    if (await this.justRotated(row)) return this.issue(row.userId, row.mfa, row.familyId);
    await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
    throw unauthorized('Your session has expired');
  }

  /**
   * Two tabs opening together, or a reply lost on a weak connection, present the same token twice within seconds.
   * That is not theft, so it still works for a moment, as long as the login has not been signed out since.
   */
  private async justRotated(row: { id: string; familyId: string }): Promise<boolean> {
    const spent = await this.prisma.refreshToken.count({ where: { id: row.id, revokedAt: { gt: new Date(Date.now() - REUSE_GRACE_MS) } } });
    return spent > 0 && (await this.prisma.refreshToken.count({ where: { familyId: row.familyId, revokedAt: null } })) > 0;
  }

  async logout(token: string): Promise<void> {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (row) await this.prisma.refreshToken.updateMany({ where: { familyId: row.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.sessions.revokeAllForUser(userId);
  }

  private encrypt(plain: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.totpKey, iv);
    const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
  }

  private decrypt(blob: string): string {
    const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64')) as [Buffer, Buffer, Buffer];
    const d = createDecipheriv('aes-256-gcm', this.totpKey, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  }

  async totpSetup(user: AuthUser) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (row.totpEnabled) throw badRequest('TOTP_ALREADY_ENABLED', 'Two-factor authentication is already on');
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: user.id }, data: { totpSecret: this.encrypt(secret) } });
    return { secret, otpauthUrl: authenticator.keyuri(row.phone, 'BarakaBari', secret) };
  }

  /** Confirms a code from the authenticator app and upgrades this login to a 2FA session. */
  async totpVerify(user: AuthUser, code: string, refreshToken: string | undefined): Promise<Session> {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!row.totpSecret || !authenticator.check(code, this.decrypt(row.totpSecret))) {
      throw badRequest('TOTP_INVALID', 'That code is incorrect');
    }
    if (!row.totpEnabled) await this.prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true } });
    let familyId = randomBytes(16).toString('hex');
    if (refreshToken) {
      const old = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) } });
      if (old?.userId === user.id) {
        familyId = old.familyId;
        await this.prisma.refreshToken.updateMany({ where: { id: old.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
    }
    return this.issue(user.id, true, familyId);
  }
}
