import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv, MailError, MailService } from '@albarakah/nest-common';
import { mailHtml } from '../dist/mail/mail.module.js';

const env = (extra: Record<string, string> = {}) =>
  loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://x:y@localhost:5432/z',
    REDIS_URL: 'redis://localhost:6379',
    S3_URL: 'http://localhost:9000',
    S3_ACCESS_KEY: 'a',
    S3_SECRET_KEY: 'b',
    S3_BUCKET: 'c',
    JWT_SECRET: 'j'.repeat(32),
    OTP_PEPPER: 'p'.repeat(32),
    TOTP_ENCRYPTION_KEY: 't'.repeat(32),
    CORS_ORIGINS: 'http://localhost',
    PUBLIC_API_BASE: 'http://localhost/api',
    STORE_URL: 'http://localhost',
    EMAIL_PROVIDER: 'brevo',
    BREVO_API_KEY: 'xkeysib-test',
    EMAIL_FROM: 'noreply@barakabari.com',
    ...extra,
  });

afterEach(() => vi.unstubAllGlobals());

describe('Brevo mail', () => {
  it('refuses to start without a key and sender', () => {
    expect(() => env({ BREVO_API_KEY: '' })).toThrow();
  });

  it('posts one recipient to the transactional API and returns its message id', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messageId: '<m1@brevo>' }), { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const id = await new MailService(env({ EMAIL_REPLY_TO: 'help@barakabari.com' })).deliver({ email: 'a@b.com', name: 'Rahim' }, 'Hi', 'Hello', '<p>Hello</p>');
    expect(id).toBe('<m1@brevo>');
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers['api-key']).toBe('xkeysib-test');
    expect(JSON.parse(init.body)).toEqual({
      sender: { email: 'noreply@barakabari.com', name: 'BarakaBari' },
      to: [{ email: 'a@b.com', name: 'Rahim' }],
      replyTo: { email: 'help@barakabari.com' },
      subject: 'Hi',
      textContent: 'Hello',
      htmlContent: '<p>Hello</p>',
    });
  });

  it('treats a 400 as permanent and a 429 as worth retrying', async () => {
    const mail = new MailService(env());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: 'invalid_parameter', message: 'email is not valid' }), { status: 400 })));
    await expect(mail.deliver('bad', 's', 't')).rejects.toMatchObject({ permanent: true });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 429 })));
    const err = await mail.deliver('a@b.com', 's', 't').catch((e) => e);
    expect(err).toBeInstanceOf(MailError);
    expect(err.permanent).toBe(false);
  });
});

describe('mailHtml', () => {
  it('escapes HTML, keeps paragraphs and links URLs', () => {
    const html = mailHtml('Hi <b>you</b>\nline two\n\nSee https://barakabari.com/orders');
    expect(html).toContain('Hi &lt;b&gt;you&lt;/b&gt;<br>line two');
    expect(html).toContain('<a href="https://barakabari.com/orders"');
    expect(html.match(/<p style="margin:0 0 14px">/g)).toHaveLength(2);
  });
});
