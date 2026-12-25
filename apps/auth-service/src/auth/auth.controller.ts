import { Body, Controller, Get, HttpCode, Inject, Module, Param, Post, Req, Res } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import {
  doctorInviteAcceptSchema, doctorInviteOtpSchema, emailOtpRequestSchema, emailOtpVerifySchema, kioskPairSchema, loginSchema, otpRequestSchema,
  passwordResetSchema, registerSchema, totpCodeSchema,
} from '@albarakah/contracts';
import type { PrismaClient } from '@albarakah/database';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Authenticated, type AuthUser, CurrentUser, Public } from '@albarakah/nest-common';
import { AppError, forbidden, unauthorized, ZodPipe } from '@albarakah/nest-common';
import { PRISMA } from '@albarakah/nest-common';
import { ENV, type Env } from '@albarakah/nest-common';
import { MailService } from '@albarakah/nest-common';
import { SmsAdminController } from '../notifications/sms.controller.js';
import { SmsService } from '../notifications/sms.service.js';
import { AuthService, demoRoles, type Session } from './auth.service.js';

const demoLoginSchema = z.object({ role: z.enum(['CUSTOMER', 'ADMIN', 'RIDER', 'DOCTOR', 'PARTNER', 'KIOSK']) });

const COOKIE = 'albarakah_refresh';
const THIRTY_DAYS = 30 * 24 * 3600;
/** Per IP, on top of the per-phone limits in AuthService. */
const StrictLimit = () => RouteConfig({ rateLimit: { max: 10, timeWindow: '10 minutes' } });
/** Higher, because Bangladeshi mobile carriers put many customers behind one shared IP. Per-phone limits still apply. */
const OtpLimit = () => RouteConfig({ rateLimit: { max: 60, timeWindow: '10 minutes' } });
/** Demo accounts have no secret to guess, and one office tries many of them; this only stops a script that never ends. */
const DemoLimit = () => RouteConfig({ rateLimit: { max: 200, timeWindow: '10 minutes' } });
/** Same shared-IP reasoning; guessing one account's password is stopped by the per-account lockout in AuthService. */
const LoginLimit = () => RouteConfig({ rateLimit: { max: 30, timeWindow: '10 minutes' } });

/**
 * Web keeps the refresh token in an httpOnly cookie that scripts cannot read. The Capacitor app has
 * no such cookie jar across origins, so it sends `X-Client: native` and stores the token in secure storage.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, @Inject(ENV) private readonly env: Env, @Inject(PRISMA) private readonly prisma: PrismaClient) {}

  private isNative(req: FastifyRequest) {
    return req.headers['x-client'] === 'native';
  }

  /** Cookie-authenticated routes reject other sites, which stops cross-site request forgery. */
  private assertOrigin(req: FastifyRequest) {
    if (this.isNative(req)) return;
    const origin = req.headers.origin;
    if (origin && !this.env.CORS_ORIGINS.includes(origin)) throw forbidden('Request origin not allowed');
  }

  private readToken(req: FastifyRequest, body?: { refreshToken?: unknown }): string | undefined {
    if (this.isNative(req)) return typeof body?.refreshToken === 'string' ? body.refreshToken : undefined;
    return req.cookies[COOKIE];
  }

  private respond(req: FastifyRequest, res: FastifyReply, s: Session) {
    if (this.isNative(req)) return s;
    void res.setCookie(COOKIE, s.refreshToken, {
      httpOnly: true, secure: this.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: THIRTY_DAYS,
    });
    return { accessToken: s.accessToken, user: s.user };
  }

  @Public()
  @LoginLimit()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.login(body.phone, body.password));
  }

  /** SMS codes are only for verifying a number the first time and for resetting a forgotten password. */
  @Public()
  @OtpLimit()
  @Post('otp/request')
  async request(@Body(new ZodPipe(otpRequestSchema)) body: z.output<typeof otpRequestSchema>) {
    await this.auth.requestAccountOtp(body.phone, body.purpose);
    return { ok: true };
  }

  @Public()
  @OtpLimit()
  @Post('register')
  @HttpCode(200)
  async register(
    @Body(new ZodPipe(registerSchema)) body: z.output<typeof registerSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.register(body.phone, body.code, body.password, body.name));
  }

  @Public()
  @OtpLimit()
  @Post('password/reset')
  @HttpCode(200)
  async resetPassword(
    @Body(new ZodPipe(passwordResetSchema)) body: z.output<typeof passwordResetSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.resetPassword(body.phone, body.code, body.password));
  }

  @Public()
  @OtpLimit()
  @Post('otp/email/request')
  async requestEmail(@Body(new ZodPipe(emailOtpRequestSchema)) body: z.output<typeof emailOtpRequestSchema>) {
    await this.auth.requestEmailOtp(body.email, body.phone);
    return { ok: true };
  }

  @Public()
  @OtpLimit()
  @Post('otp/email/verify')
  @HttpCode(200)
  async verifyEmail(
    @Body(new ZodPipe(emailOtpVerifySchema)) body: z.output<typeof emailOtpVerifySchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.verifyEmailOtp(body.email, body.phone, body.code, body.name));
  }

  // ---- doctor invitation: link from the email → confirm the login phone by SMS → doctor account ----

  @Public()
  @OtpLimit()
  @Get('doctor-invite/:token')
  async invite(@Param('token') token: string) {
    return this.auth.inviteInfo(token);
  }

  @Public()
  @OtpLimit()
  @Post('doctor-invite/:token/otp')
  async inviteOtp(@Param('token') token: string, @Body(new ZodPipe(doctorInviteOtpSchema)) body: z.output<typeof doctorInviteOtpSchema>) {
    await this.auth.requestInviteOtp(token, body.phone);
    return { ok: true };
  }

  @Public()
  @OtpLimit()
  @Post('doctor-invite/:token/accept')
  @HttpCode(200)
  async inviteAccept(
    @Param('token') token: string,
    @Body(new ZodPipe(doctorInviteAcceptSchema)) body: z.output<typeof doctorInviteAcceptSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.acceptInvite(token, body.phone, body.code, body.password));
  }

  /** A medical centre's shared tablet signs in with a one-time code its admin made, not a phone and password. */
  @Public()
  @LoginLimit()
  @Post('kiosk/pair')
  @HttpCode(200)
  async pairKiosk(
    @Body(new ZodPipe(kioskPairSchema)) body: z.output<typeof kioskPairSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.pairKiosk(body.code));
  }

  /** Empty unless DEMO_LOGIN is on, so the sign-in pages know whether to show the demo buttons. */
  @Public()
  @Get('demo-accounts')
  async demoAccounts() {
    return { roles: this.env.DEMO_LOGIN ? await this.auth.demoAccounts() : [] };
  }

  @Public()
  @DemoLimit()
  @Post('demo-login')
  @HttpCode(200)
  async demoLogin(
    @Body(new ZodPipe(demoLoginSchema)) body: z.output<typeof demoLoginSchema>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    if (!this.env.DEMO_LOGIN || !demoRoles(this.env.NODE_ENV === 'production').includes(body.role)) {
      throw new AppError(404, 'NOT_FOUND', 'Not found');
    }
    this.assertOrigin(req);
    return this.respond(req, res, await this.auth.demoLogin(body.role));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() body: { refreshToken?: unknown } | undefined, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    this.assertOrigin(req);
    const token = this.readToken(req, body);
    if (!token) throw unauthorized();
    return this.respond(req, res, await this.auth.refresh(token));
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Body() body: { refreshToken?: unknown } | undefined, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    this.assertOrigin(req);
    const token = this.readToken(req, body);
    if (token) await this.auth.logout(token);
    void res.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  }

  @Authenticated()
  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const row = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return { id: row.id, phone: row.phone, name: row.name, role: row.role, totpEnabled: row.totpEnabled, mfa: user.mfa };
  }

  @Authenticated()
  @Post('totp/setup')
  totpSetup(@CurrentUser() user: AuthUser) {
    return this.auth.totpSetup(user);
  }

  @Authenticated()
  @StrictLimit()
  @Post('totp/verify')
  @HttpCode(200)
  async totpVerify(
    @CurrentUser() user: AuthUser,
    @Body() body: { code?: unknown; refreshToken?: unknown },
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    this.assertOrigin(req);
    const { code } = new ZodPipe(totpCodeSchema).transform({ code: body.code });
    return this.respond(req, res, await this.auth.totpVerify(user, code, this.readToken(req, body)));
  }
}

@Module({ controllers: [AuthController, SmsAdminController], providers: [AuthService, SmsService, MailService], exports: [AuthService, SmsService, MailService] })
export class AuthModule {}
