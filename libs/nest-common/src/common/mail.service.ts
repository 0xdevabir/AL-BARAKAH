import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { AppError } from './errors.js';

export type MailTo = string | { email: string; name?: string };

/** A send that did not go out. `permanent` means retrying the same message will not help (bad address, rejected). */
export class MailError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/**
 * Sends email (login codes, doctor invitations, prescriptions, admin mail). Brevo goes through its transactional
 * API; smtp through any mail server; console mode logs the message so local testing needs no mailbox.
 */
@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  get provider() {
    return this.env.EMAIL_PROVIDER;
  }

  get from() {
    return this.env.EMAIL_FROM ? { email: this.env.EMAIL_FROM, name: this.env.EMAIL_FROM_NAME } : null;
  }

  /** For system emails: a failure becomes a friendly 503 for the request that triggered it. */
  async send(to: MailTo, subject: string, text: string, html?: string): Promise<void> {
    try {
      await this.deliver(to, subject, text, html);
    } catch (err) {
      if (err instanceof AppError) throw err;
      this.log.warn(`Email send failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      throw new AppError(503, 'EMAIL_UNAVAILABLE', 'Email is temporarily unavailable. Please try again in a moment.');
    }
  }

  /** One message to one person. Resolves with the provider's message id; throws MailError when it did not go out. */
  async deliver(to: MailTo, subject: string, text: string, html?: string): Promise<string | undefined> {
    const rcpt = typeof to === 'string' ? { email: to } : to;
    if (this.env.EMAIL_PROVIDER === 'console') {
      this.log.log(`[dev email] to ${rcpt.email}: ${subject} — ${text}`);
      return undefined;
    }
    if (this.env.EMAIL_PROVIDER === 'brevo') return this.brevo(rcpt, subject, text, html);
    return this.smtp(rcpt, subject, text, html);
  }

  private async brevo(to: { email: string; name?: string }, subject: string, text: string, html?: string) {
    let res: Response;
    try {
      res = await fetch(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': this.env.BREVO_API_KEY!, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: this.from,
          to: [to.name ? { email: to.email, name: to.name } : { email: to.email }],
          ...(this.env.EMAIL_REPLY_TO ? { replyTo: { email: this.env.EMAIL_REPLY_TO } } : {}),
          subject,
          textContent: text,
          ...(html ? { htmlContent: html } : {}),
        }),
        signal: AbortSignal.timeout(12_000),
      });
    } catch (err) {
      throw new MailError(`Brevo unreachable: ${err instanceof Error ? err.message : 'network error'}`, false);
    }
    const body = (await res.json().catch(() => ({}))) as { messageId?: string; code?: string; message?: string };
    if (res.ok) return body.messageId;
    const why = `Brevo ${res.status}${body.code ? ` ${body.code}` : ''}: ${body.message ?? res.statusText}`;
    // 400 (bad address/content) won't change on retry; 401/403 (key, unverified sender), 429 and 5xx might.
    throw new MailError(why, res.status === 400);
  }

  private async smtp(to: { email: string; name?: string }, subject: string, text: string, html?: string) {
    try {
      const nodemailer = await import('nodemailer');
      const transport = nodemailer.createTransport({
        host: this.env.SMTP_HOST!,
        port: this.env.SMTP_PORT!,
        secure: this.env.SMTP_PORT === 465,
        auth: this.env.SMTP_USER ? { user: this.env.SMTP_USER, pass: this.env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 12_000,
      });
      const info = await transport.sendMail({
        from: { name: this.env.EMAIL_FROM_NAME, address: this.env.EMAIL_FROM! },
        to: to.name ? { address: to.email, name: to.name } : to.email,
        ...(this.env.EMAIL_REPLY_TO ? { replyTo: this.env.EMAIL_REPLY_TO } : {}),
        subject,
        text,
        ...(html ? { html } : {}),
      });
      return info.messageId as string | undefined;
    } catch (err) {
      throw new MailError(`SMTP: ${err instanceof Error ? err.message : 'unknown error'}`, false);
    }
  }
}
