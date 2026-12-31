import { z } from 'zod';

const secret = z.string().min(32);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SERVICE_ROLE: z.enum(['api', 'worker', 'all']).default('all'),
  // Per address. Generous because many Bangladeshi mobile users share one carrier address.
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(1200),
  // One-tap sign-in to the seeded demo accounts, for testing. Turn off before real patients arrive.
  DEMO_LOGIN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // Adds the demo admin to those buttons in production. Anyone who opens /login is then an admin: testing only.
  DEMO_ADMIN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  /**
   * Full S3 API address for a hosted service such as Cloudflare R2
   * (https://<account id>.r2.cloudflarestorage.com). When set it replaces S3_ENDPOINT, S3_PORT and S3_USE_SSL.
   */
  S3_URL: z.url().optional(),
  S3_ENDPOINT: z.string().min(1).optional(),
  S3_PORT: z.coerce.number().int().optional(),
  S3_USE_SSL: z.stringbool().default(false),
  /** R2 uses `auto`. */
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  /** Address phones use for signed file links, such as https://files.example.com. Defaults to the internal one. */
  S3_PUBLIC_URL: z.url().optional(),
  /** Public bucket for product photos that staff upload. Optional; without it staff paste image links. */
  S3_IMAGES_BUCKET: z.string().min(1).optional(),
  /** Public address of that bucket: an R2 custom domain such as https://images.example.com, or its r2.dev URL. */
  S3_IMAGES_PUBLIC_URL: z.url().optional(),
  JWT_SECRET: secret,
  OTP_PEPPER: secret,
  TOTP_ENCRYPTION_KEY: secret,
  CORS_ORIGINS: z.string().transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  PUBLIC_API_BASE: z.url(),
  STORE_URL: z.url(),
  /** Staff portal address, used in doctor invitation links. */
  STAFF_URL: z.url().default('http://localhost:3001'),
  SMS_PROVIDER: z.enum(['console', 'bulksmsbd']).default('console'),
  SMS_API_KEY: z.string().optional(),
  /** The sender ID approved on the BulkSMSBD account. */
  SMS_SENDER_ID: z.string().optional(),
  /** console logs emails (local); brevo sends through Brevo's transactional API; smtp through any mail server. */
  EMAIL_PROVIDER: z.enum(['console', 'brevo', 'smtp']).default('console'),
  /** Sender address. With Brevo it must be a sender or domain verified in the Brevo account. */
  EMAIL_FROM: z.email().optional(),
  EMAIL_FROM_NAME: z.string().min(1).default('BarakaBari'),
  /** Where replies go; defaults to EMAIL_FROM. */
  EMAIL_REPLY_TO: z.email().optional(),
  /** Brevo → SMTP & API → API keys (starts with xkeysib-). */
  BREVO_API_KEY: z.string().min(1).optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  BKASH_MODE: z.enum(['fake', 'sandbox', 'live']).default('fake'),
  BKASH_APP_KEY: z.string().optional(),
  BKASH_APP_SECRET: z.string().optional(),
  BKASH_USERNAME: z.string().optional(),
  BKASH_PASSWORD: z.string().optional(),
  /**
   * Google OAuth client (Google Cloud console → APIs & Services → Credentials, type "Web application").
   * Lets doctors connect their Google account so each visit gets a Calendar event with its own Meet link.
   * Without it, visits use the doctor's own Meet room or a private video room.
   */
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  /** Defaults to PUBLIC_API_BASE + /integrations/google/callback; register exactly this URL with Google. */
  GOOGLE_REDIRECT_URI: z.url().optional(),
  /** Audio calls: public servers that help two devices find each other. Comma separated. */
  STUN_URLS: z.string().default('stun:stun.l.google.com:19302').transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  /**
   * Relay for audio calls on networks that block direct connections (common on mobile data), such as
   * turn:turn.example.com:3478. Works with coturn's use-auth-secret; TURN_SECRET is its static-auth-secret.
   */
  TURN_URLS: z.string().default('').transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
  TURN_SECRET: z.string().transform((v) => v || undefined).optional(),
  /**
   * Lets Claude read photos of handwritten prescriptions. Setting it sends those photos to Anthropic. Without it
   * they are read on this server, which copes with print and neat capitals but not most handwriting.
   */
  ANTHROPIC_API_KEY: z.string().transform((v) => v || undefined).optional(),
}).superRefine((e, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
  if (e.NODE_ENV === 'production') {
    // These would each let someone get free goods if they reached production. DEMO_LOGIN is allowed: the demo
    // admin stays refused in production unless DEMO_ADMIN is also on (see demoRoles in auth-service).
    if (e.BKASH_MODE === 'fake') fail('BKASH_MODE=fake is not allowed in production');
    if (e.SMS_PROVIDER === 'console') fail('SMS_PROVIDER=console is not allowed in production');
    if (e.CORS_ORIGINS.includes('*')) fail('CORS_ORIGINS must not contain * in production');
  }
  if (!e.S3_URL && !(e.S3_ENDPOINT && e.S3_PORT)) fail('Set S3_URL, or both S3_ENDPOINT and S3_PORT');
  if (!!e.S3_IMAGES_BUCKET !== !!e.S3_IMAGES_PUBLIC_URL) fail('S3_IMAGES_BUCKET and S3_IMAGES_PUBLIC_URL must be set together');
  if (e.BKASH_MODE !== 'fake' && !(e.BKASH_APP_KEY && e.BKASH_APP_SECRET && e.BKASH_USERNAME && e.BKASH_PASSWORD)) {
    fail('bKash credentials are required unless BKASH_MODE=fake');
  }
  if (!!e.TURN_URLS.length !== !!e.TURN_SECRET) fail('TURN_URLS and TURN_SECRET must be set together');
  if (!!e.GOOGLE_CLIENT_ID !== !!e.GOOGLE_CLIENT_SECRET) fail('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together');
  if (e.SMS_PROVIDER === 'bulksmsbd' &&!(e.SMS_API_KEY && e.SMS_SENDER_ID)) fail('SMS_API_KEY and SMS_SENDER_ID are required when SMS_PROVIDER=bulksmsbd');
  if (e.EMAIL_PROVIDER === 'smtp' && !(e.SMTP_HOST && e.SMTP_PORT && e.EMAIL_FROM)) {
    fail('SMTP_HOST, SMTP_PORT and EMAIL_FROM are required when EMAIL_PROVIDER=smtp');
  }
  if (e.EMAIL_PROVIDER === 'brevo' && !(e.BREVO_API_KEY && e.EMAIL_FROM)) {
    fail('BREVO_API_KEY and EMAIL_FROM are required when EMAIL_PROVIDER=brevo');
  }
});

export type Env = z.infer<typeof schema>;

/** Fails at boot, listing every problem, instead of failing later on a customer's request. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
