export {
  AccessGuard,
  Authenticated,
  CurrentUser,
  Public,
  RequirePermission,
  TokenService,
  routeAccess,
  type AuthUser,
  type AuthedRequest,
} from './common/auth.js';
export {
  AllExceptionsFilter,
  AppError,
  ZodPipe,
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
} from './common/errors.js';
export { InfraModule } from './common/infra.module.js';
export { PRISMA, REDIS } from './common/tokens.js';
export { SessionService } from './common/session.service.js';
export { MailError, MailService, type MailTo } from './common/mail.service.js';
export { ENV, loadEnv, type Env } from './config/env.js';
export { createNestApp } from './bootstrap.js';

export { isKioskPhone, KIOSK_CODE_TTL_S, kioskCodeKey, kioskOpenCodeKey, kioskPhone, newKioskCode } from './common/kiosk-code.js';
