'use client';

import { ApiError, Bi, CodeBoxes, Icon, Segmented, T } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BrandLockup } from '@/components/BrandLockup';
import { KioskPair } from '@/components/KioskPair';
import { Land } from '@/components/Scene';
import { QuickDemo } from '@/components/QuickDemo';
import { useApi } from '@/lib/api';
import { isPortalPath, portalHref, portalPath } from '@/lib/portal';

/** login: phone + password. register / reset: the SMS code proves the number, then a password is set. */
type Mode = 'login' | 'register' | 'reset';

const COPY: Record<Mode, { title: string; bn: string; blurb: string; blurbBn: string }> = {
  login: { title: 'Sign in', bn: 'লগইন করুন', blurbBn: 'মোবাইল নম্বর আর পাসওয়ার্ড দিন।', blurb: 'Sign in with your mobile number and password.' },
  register: { title: 'Create your account', bn: 'নতুন অ্যাকাউন্ট খুলুন', blurbBn: 'নম্বর যাচাইয়ের জন্য একবার কোড পাঠাব, তারপর পাসওয়ার্ড দেবেন।', blurb: 'We text a code once to verify your number, then you choose a password.' },
  reset: { title: 'Reset password', bn: 'পাসওয়ার্ড বদলান', blurbBn: 'আপনার নম্বরে কোড পাঠাব, তারপর নতুন পাসওয়ার্ড দেবেন।', blurb: 'We text a code to your number so you can choose a new password.' },
};

/** Server errors that mean "you are on the wrong form": offer the right one in a tap. */
const REDIRECTS: Record<string, { mode: Mode; label: string }> = {
  ALREADY_REGISTERED: { mode: 'login', label: 'Sign in instead' },
  NO_ACCOUNT: { mode: 'register', label: 'Create an account' },
  NO_PASSWORD: { mode: 'register', label: 'Verify number and set a password' },
  LOGIN_LOCKED: { mode: 'reset', label: 'Reset password' },
};

const RESEND_AFTER = 30;

/** Same rule as the server's phoneSchema: 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX. */
function normalizePhone(raw: string): string | null {
  const v = raw.replace(/[\s-]/g, '');
  return /^(\+?88)?01[3-9]\d{8}$/.test(v) ? `+88${v.slice(-11)}` : null;
}

export default function LoginPage() {
  const { api, user, ready: sessionReady } = useApi();
  const router = useRouter();
  const leaving = useRef(false);
  // Admins finish here too: a second step for their authenticator code, on this same page.
  const [twoFactor, setTwoFactor] = useState<null | { setup: { secret: string; otpauthUrl: string } | null }>(null);
  const twoFactorStarted = useRef(false);

  function startTwoFactor(u: { totpEnabled?: boolean }) {
    if (twoFactorStarted.current) return;
    twoFactorStarted.current = true;
    setError(null);
    setCode('');
    if (u.totpEnabled) return setTwoFactor({ setup: null });
    api
      .totpSetup()
      .then((setup) => setTwoFactor({ setup }))
      .catch(() => setTwoFactor({ setup: null }));
  }

  /** The one sign-in for everyone: customers go back to the store, staff and partners to their own portal. */
  function goOn(u: { role: string; mfa?: boolean; totpEnabled?: boolean }, fallback: string) {
    if (u.role === 'ADMIN' && !u.mfa) return startTwoFactor(u);
    // Signing in reaches here twice (the form, and the effect below); a second redirect would cancel the first.
    if (leaving.current) return;
    leaving.current = true;
    const next = nextParam();
    const portal = portalPath(u, next);
    if (!portal) return router.replace(next && !isPortalPath(next) ? next : fallback);
    const to = portalHref(portal);
    if (to.go) window.location.replace(to.href);
    else router.replace('/');
  }

  // Setting up a shared device: with the code from its QR, or '' to type one.
  const [kiosk, setKiosk] = useState<string | null>(null);

  // Already signed in: skip the form, unless a kiosk's code was scanned.
  useEffect(() => {
    const scanned = window.location.hash.match(/^#kiosk=([\w-]+)$/)?.[1];
    if (scanned) {
      window.history.replaceState(null, '', window.location.pathname);
      setKiosk(scanned);
      leaving.current = true;
      return;
    }
    if (sessionReady && user && !leaving.current) goOn(user, '/account');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionReady, user]);

  const [mode, setMode] = useState<Mode>('login');
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const normalized = normalizePhone(phone);
  const phoneInvalid = phoneTouched && phone.trim() !== '' && !normalized;

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (sent) codeRef.current?.focus();
  }, [sent]);

  function switchTo(next: Mode) {
    setMode(next);
    setSent(false);
    setCode('');
    setPassword('');
    setShowPassword(false);
    setCooldown(0);
    setError(null);
  }

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? { message: err.message, code: err.code } : { message: fallback });
    } finally {
      setBusy(false);
    }
  }

  const signIn = () =>
    run(async () => {
      goOn(await api.login(normalized!, password), '/account');
    }, 'Could not sign in. Check your connection and try again.');

  const sendCode = () =>
    run(async () => {
      await api.requestOtp(normalized!, mode === 'reset' ? 'reset' : 'register');
      setSent(true);
      setCooldown(RESEND_AFTER);
    }, 'Could not send the code. Try again in a moment.');

  const finish = () =>
    run(async () => {
      const u =
        mode === 'register'
          ? await api.register(normalized!, code, password, name.trim() || undefined)
          : await api.resetPassword(normalized!, code, password);
      goOn(u, '/account');
    }, 'Could not verify the code.');

  const verifyTwoFactor = () =>
    run(async () => {
      await api.totpVerify(code);
      goOn(api.user!, '/admin');
    }, 'That code did not work. Enter the current code from your authenticator.');

  async function switchAccount() {
    await api.logout();
    twoFactorStarted.current = false;
    setTwoFactor(null);
    setCode('');
    setPassword('');
    setError(null);
  }

  const ready =
    !!normalized &&
    (mode === 'login' ? password.length > 0 : !sent || (code.length === 6 && password.length >= 8));

  function submit() {
    setPhoneTouched(true);
    if (busy || !ready) return;
    if (mode === 'login') void signIn();
    else if (!sent) void sendCode();
    else void finish();
  }

  const needsPassword = mode === 'login' || sent;
  const redirect = error?.code ? REDIRECTS[error.code] : undefined;
  const submitLabel = busy
    ? <Bi bn="একটু অপেক্ষা করুন" en="Please wait…" />
    : mode === 'login'
      ? <Bi bn="লগইন" en="Sign in" />
      : !sent
        ? <Bi bn="কোড পাঠান" en="Send code" />
        : mode === 'register'
          ? <Bi bn="অ্যাকাউন্ট খুলুন" en="Create account" />
          : <Bi bn="পাসওয়ার্ড সেভ করুন" en="Save new password" />;

  if (kiosk !== null) {
    return (
      <KioskPair
        scanned={kiosk}
        onPaired={(u) => { leaving.current = false; goOn(u, '/'); }}
        onCancel={() => { leaving.current = false; setKiosk(null); if (user) goOn(user, '/account'); }}
      />
    );
  }

  if (twoFactor) {
    const { setup } = twoFactor;
    return (
      <div className="login-screen">
        <header className="login-head">
          <BrandLockup size={30} />
          <h1 className="title">{setup ? 'Set up two-step sign-in' : 'One more step'}</h1>
          <p className="muted">
            {setup
              ? 'Admin accounts need an authenticator app. Add this key to it, then enter the 6-digit code it shows.'
              : 'Open your authenticator app and enter the current code for BarakaBari.'}
          </p>
        </header>

        <form
          className="login-panel"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && code.length === 6) void verifyTwoFactor();
          }}
        >
          {setup && (
            <div className="field">
              Setup key
              <code className="login-secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              <div className="login-links">
                <button type="button" className="link-btn" onClick={() => void navigator.clipboard?.writeText(setup.secret)}>
                  Copy key
                </button>
                <a className="link-btn" href={setup.otpauthUrl}>
                  Open in authenticator
                </a>
              </div>
            </div>
          )}

          <label className="field">
            <Bi line bn="৬ সংখ্যার কোড" en="6-digit code" />
            <CodeBoxes value={code} onChange={setCode} autoFocus bad={!!error} />
          </label>

          {error && (
            <div className="login-error" role="alert">
              <p>{error.message}</p>
            </div>
          )}

          <button type="submit" className="btn primary block" disabled={busy || code.length !== 6}>
            {busy ? <T>Please wait…</T> : <T>Continue</T>}
          </button>

          <div className="login-links">
            {setup ? (
              <button type="button" className="link-btn" disabled={busy} onClick={() => setTwoFactor({ setup: null })}>
                I already set this up
              </button>
            ) : null}
            <button type="button" className="link-btn" disabled={busy} onClick={() => void switchAccount()}>
              Use another account
            </button>
          </div>
        </form>
      </div>
    );
  }

  // The parcel on the picture gets further with every step that is done.
  const step = sent ? 'code' : mode === 'reset' ? 'reset' : 'number';

  return (
    <div className="login-screen two">
      <aside className="login-side">
        <BrandLockup size={30} />
        <p><Bi bn="ডাক্তার ফোনে, ওষুধ দরজায়" en="A doctor on your phone, medicine at your door" /></p>
        <Land />
      </aside>
      <div className="login-main">
      {mode === 'login' ? <QuickDemo /> : null}
      <header className="login-head" key={`${mode}${sent}`}>
        <h1 className="title"><Bi bn={COPY[mode].bn} en={COPY[mode].title} /></h1>
        <p className="muted">
          {sent ? (
            <>
              <span lang="bn">কোড পাঠানো হয়েছে।</span> We sent a 6-digit code to <strong>{normalized}</strong>.{' '}
              <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo(mode)}><T>Change number</T></button>
            </>
          ) : (
            <Bi bn={COPY[mode].blurbBn} en={COPY[mode].blurb} />
          )}
        </p>
      </header>

      <form
        className="login-panel"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {mode !== 'reset' && !sent && (
          <Segmented
            label="Sign in or create an account"
            value={mode}
            onChange={switchTo}
            options={[
              { value: 'login', label: <Bi bn="লগইন" en="Sign in" /> },
              { value: 'register', label: <Bi bn="নতুন অ্যাকাউন্ট" en="Create account" /> },
            ]}
          />
        )}

        <div className="login-step" key={step} data-step={step}>
        {/* Kept on the page after the first step so password managers save the right number. */}
        {sent ? <input className="sr-only" type="text" autoComplete="username" value={phone} readOnly tabIndex={-1} aria-hidden="true" /> : null}
        {sent ? null : <label className="field">
          <Bi line bn="মোবাইল নম্বর" en="Mobile number" />
          <input
            className="input"
            type="tel"
            value={phone}
            placeholder="01XXXXXXXXX"
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
            onBlur={() => setPhoneTouched(true)}
            inputMode="tel"
            autoComplete={mode === 'login' ? 'username' : 'tel'}
            autoFocus
            maxLength={16}
            aria-invalid={phoneInvalid || undefined}
          />
          {phoneInvalid && <span className="field-hint bad">সঠিক মোবাইল নম্বর দিন, যেমন 01712345678. Enter a Bangladeshi mobile number.</span>}
        </label>}

        {sent && (
          <label className="field">
            <Bi line bn="৬ সংখ্যার কোড" en="6-digit code" />
            <CodeBoxes
              inputRef={codeRef}
              value={code}
              bad={!!error && /CODE|OTP/.test(error.code ?? '')}
              onChange={(v) => {
                setCode(v);
                if (v.length === 6) passwordRef.current?.focus();
              }}
            />
          </label>
        )}

        {sent && mode === 'register' && (
          <label className="field">
            <Bi line bn="আপনার নাম" en="Your name (optional)" />
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
          </label>
        )}

        {needsPassword && (
          <div className="field">
            <div className="field-row">
              <label htmlFor="login-password">{mode === 'login' ? <Bi line bn="পাসওয়ার্ড" en="Password" /> : <Bi line bn="নতুন পাসওয়ার্ড" en="New password" />}</label>
              {mode === 'login' && (
                <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo('reset')}>
                  <Bi line bn="ভুলে গেছেন?" en="Forgot password?" />
                </button>
              )}
            </div>
            <div className="pw-wrap">
              <input
                ref={passwordRef}
                id="login-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                maxLength={128}
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <T line>Hide</T> : <T line>Show</T>}
              </button>
            </div>
            {mode !== 'login' && (
              <span className={`field-hint${password.length >= 8 ? ' ok' : ''}`}>
                {password.length >= 8 ? <Icon name="check" size={14} /> : null}<Bi line bn="কমপক্ষে ৮ অক্ষর" en="At least 8 characters" />
              </span>
            )}
          </div>
        )}
        </div>

        {error && (
          <div className="login-error" role="alert">
            <p>{error.message}</p>
            {redirect && redirect.mode !== mode && (
              <button type="button" className="link-btn" onClick={() => switchTo(redirect.mode)}>
                {redirect.label}
              </button>
            )}
          </div>
        )}

        <button type="submit" className="btn primary block" disabled={busy || !ready}>
          {submitLabel}
        </button>

        {sent && (
          <div className="login-links">
            <button type="button" className="link-btn" disabled={busy || cooldown > 0} onClick={() => void sendCode()}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </button>
          </div>
        )}

        {mode === 'reset' && !sent && (
          <div className="login-links">
            <button type="button" className="link-btn" disabled={busy} onClick={() => switchTo('login')}>
              <T>Back to sign in</T>
            </button>
          </div>
        )}
      </form>

      {mode === 'login' && (
        <div className="login-links">
          <button type="button" className="link-btn" onClick={() => { leaving.current = true; setKiosk(''); }}><Bi line bn="সেন্টারের কিয়স্ক চালু করুন" en="Set up a kiosk for a medical centre" /></button>
        </div>
      )}
      </div>
    </div>
  );
}

/** The page that sent the visitor here, if it is one of ours. */
function nextParam() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}
