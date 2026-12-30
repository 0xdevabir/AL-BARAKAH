'use client';

import { ApiError, Bi, bnNum, CodeBoxes, Icon, say, T, useLang } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { KioskPair } from '@/components/KioskPair';
import { LoginFrame } from '@/components/LoginFrame';
import { QuickDemo } from '@/components/QuickDemo';
import { useApi } from '@/lib/api';
import { isPortalPath, portalHref, portalPath } from '@/lib/portal';

/**
 * Everyone starts with their number. One we know goes on to its password; a new one is texted a code and chooses a
 * password. 'reset' is the same code step for a number whose password was forgotten.
 */
type Step = 'number' | 'password' | 'register' | 'reset';

/** What went wrong, in both languages, for the errors people meet while signing in. Others show the server's own words. */
const SAY: Record<string, [bn: string, en: string]> = {
  INVALID_CREDENTIALS: ['পাসওয়ার্ড ঠিক হয়নি। আবার দিন।', 'That password is not right. Try again.'],
  LOGIN_LOCKED: ['অনেকবার ভুল হয়েছে। ১৫ মিনিট পরে চেষ্টা করুন, অথবা পাসওয়ার্ড বদলান।', 'Too many wrong passwords. Try again in 15 minutes, or reset your password.'],
  OTP_INVALID: ['কোডটি ঠিক নয় বা সময় শেষ।', 'That code is wrong or has run out.'],
  OTP_RATE_LIMITED: ['অনেকবার কোড চাওয়া হয়েছে। কয়েক মিনিট পরে চেষ্টা করুন।', 'Too many codes requested. Try again in a few minutes.'],
  ACCOUNT_DISABLED: ['এই অ্যাকাউন্টটি বন্ধ আছে।', 'This account has been disabled.'],
  OFFLINE: ['সংযোগ হয়নি। ইন্টারনেট দেখে আবার চেষ্টা করুন।', 'Could not connect. Check your internet and try again.'],
};

const RESEND_AFTER = 30;

/** Same rule as the server's phoneSchema: 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX. */
function normalizePhone(raw: string): string | null {
  const v = raw.replace(/[\s-]/g, '');
  return /^(\+?88)?01[3-9]\d{8}$/.test(v) ? `+88${v.slice(-11)}` : null;
}

export default function LoginPage() {
  useLang();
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

  const [step, setStep] = useState<Step>('number');
  const [phone, setPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  /** The code already on its way, so going back and on again does not text a second one. */
  const [texted, setTexted] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; code?: string } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const normalized = normalizePhone(phone);
  const phoneInvalid = phoneTouched && phone.trim() !== '' && !normalized;
  const withCode = step === 'register' || step === 'reset';

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function show(next: Step) {
    setStep(next);
    setCode('');
    setPassword('');
    setShowPassword(false);
    setError(null);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? { message: err.message, code: err.code } : { message: '', code: 'OFFLINE' });
    } finally {
      setBusy(false);
    }
  }

  async function text(purpose: 'register' | 'reset') {
    await api.requestOtp(normalized!, purpose);
    setTexted(`${purpose}:${normalized}`);
    setCooldown(RESEND_AFTER);
  }

  /** The server texts a code only when the number is new, and says so when it already has a password. */
  const findNumber = () =>
    run(async () => {
      if (cooldown > 0 && texted === `register:${normalized}`) return show('register');
      try {
        await text('register');
        show('register');
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'ALREADY_REGISTERED')) throw err;
        show('password');
      }
    });

  const forgot = () =>
    run(async () => {
      if (!(cooldown > 0 && texted === `reset:${normalized}`)) await text('reset');
      show('reset');
    });

  const signIn = () => run(async () => goOn(await api.login(normalized!, password), '/account'));

  const finish = () =>
    run(async () => {
      try {
        goOn(
          step === 'register'
            ? await api.register(normalized!, code, password, name.trim() || undefined)
            : await api.resetPassword(normalized!, code, password),
          '/account',
        );
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ALREADY_REGISTERED') return show('password');
        throw err;
      }
    });

  const verifyTwoFactor = () =>
    run(async () => {
      await api.totpVerify(code);
      goOn(api.user!, '/admin');
    });

  async function switchAccount() {
    await api.logout();
    twoFactorStarted.current = false;
    setTwoFactor(null);
    show('number');
  }

  const ready = !!normalized && (step === 'number' || (step === 'password' ? password.length > 0 : code.length === 6 && password.length >= 8));

  function submit() {
    setPhoneTouched(true);
    if (busy || !ready) return;
    if (step === 'number') void findNumber();
    else if (step === 'password') void signIn();
    else void finish();
  }

  const said = error?.code ? SAY[error.code] : undefined;
  const problem = error ? (
    <div className="login-error" role="alert">
      <p>{said ? <Bi bn={said[0]} en={said[1]} /> : say(error.message)}</p>
    </div>
  ) : null;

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
      <LoginFrame
        step={setup ? 'setup' : 'totp'}
        title={setup ? say('Set up two-step sign-in') : say('One more step')}
        blurb={setup
          ? say('Admin accounts need an authenticator app. Add this key to it, then enter the 6-digit code it shows.')
          : say('Open your authenticator app and enter the current code for BarakaBari.')}
      >
        <form
          className="login-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && code.length === 6) void verifyTwoFactor();
          }}
        >
          {setup && (
            <div className="field">
              {say('Setup key')}
              <code className="login-secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
              <div className="login-links">
                <button type="button" className="link-btn" onClick={() => void navigator.clipboard?.writeText(setup.secret)}>
                  {say('Copy key')}
                </button>
                <a className="link-btn" href={setup.otpauthUrl}>
                  {say('Open in authenticator')}
                </a>
              </div>
            </div>
          )}
          <label className="field">
            <Bi line bn="৬ সংখ্যার কোড" en="6-digit code" />
            <CodeBoxes value={code} onChange={setCode} autoFocus bad={!!error} />
          </label>
          {problem}
          <button type="submit" className="btn primary block" disabled={busy || code.length !== 6}>
            {busy ? <T>Please wait…</T> : <T>Continue</T>}
          </button>
          <div className="login-links">
            {setup ? (
              <button type="button" className="link-btn" disabled={busy} onClick={() => setTwoFactor({ setup: null })}>
                {say('I already set this up')}
              </button>
            ) : null}
            <button type="button" className="link-btn" disabled={busy} onClick={() => void switchAccount()}>
              {say('Use another account')}
            </button>
          </div>
        </form>
      </LoginFrame>
    );
  }

  const TITLE: Record<Step, React.ReactNode> = {
    number: <Bi bn="লগইন করুন" en="Sign in" />,
    password: <Bi bn="আবার স্বাগতম" en="Welcome back" />,
    register: <Bi bn="নতুন অ্যাকাউন্ট" en="Create your account" />,
    reset: <Bi bn="নতুন পাসওয়ার্ড দিন" en="Choose a new password" />,
  };

  return (
    <LoginFrame
      step={step}
      title={TITLE[step]}
      blurb={step === 'number' ? (
        <Bi bn="মোবাইল নম্বর দিন। নতুন হলে অ্যাকাউন্টও এখানেই খুলবে।" en="Enter your mobile number. If you are new, this also opens your account." />
      ) : (
        <>
          {withCode ? <Bi bn="এই নম্বরে ৬ সংখ্যার কোড পাঠিয়েছি।" en="We texted a 6-digit code to this number." /> : null}
          <span className="login-number">
            <Icon name="mobile" size={20} />
            <strong>{`0${normalized?.slice(4)}`}</strong>
            <button type="button" className="link-btn" data-back disabled={busy} onClick={() => show('number')}><T line>Change</T><span className="sr-only">{' '}{say('number')}</span></button>
          </span>
        </>
      )}
      foot={step === 'number' ? (
        <div className="login-links">
          <button type="button" className="link-btn quiet" onClick={() => { leaving.current = true; setKiosk(''); }}><Bi line bn="সেন্টারের কিয়স্ক চালু করুন" en="Set up a kiosk" /></button>
        </div>
      ) : null}
    >
      <form
        className="login-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="login-step" key={step} data-step={step}>
          {step === 'number' ? (
            <label className="field">
              <Bi line bn="মোবাইল নম্বর" en="Mobile number" />
              <input
                className="input"
                type="tel"
                value={phone}
                placeholder={say('01XXXXXXXXX')}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                onBlur={() => setPhoneTouched(true)}
                inputMode="tel"
                autoComplete="username"
                autoFocus
                maxLength={16}
                aria-invalid={phoneInvalid || undefined}
              />
              {phoneInvalid && <span className="field-hint bad"><Bi bn="সঠিক মোবাইল নম্বর দিন, যেমন 01712345678।" en="Enter a Bangladeshi mobile number, like 01712345678." /></span>}
            </label>
          ) : (
            // Kept on the page after the first step so password managers save the right number.
            <input className="sr-only" type="text" autoComplete="username" value={phone} readOnly tabIndex={-1} aria-hidden="true" />
          )}

          {withCode && (
            <label className="field">
              <Bi line bn="৬ সংখ্যার কোড" en="6-digit code" />
              <CodeBoxes
                value={code}
                autoFocus
                bad={error?.code === 'OTP_INVALID'}
                onChange={(v) => {
                  setCode(v);
                  if (v.length === 6) passwordRef.current?.focus();
                }}
              />
            </label>
          )}

          {step !== 'number' && (
            <div className="field">
              <div className="field-row">
                <label htmlFor="login-password">{step === 'password' ? <Bi line bn="পাসওয়ার্ড" en="Password" /> : <Bi line bn="নতুন পাসওয়ার্ড" en="New password" />}</label>
                {step === 'password' && (
                  <button type="button" className="link-btn" disabled={busy} onClick={() => void forgot()}>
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
                  autoComplete={step === 'password' ? 'current-password' : 'new-password'}
                  autoFocus={step === 'password'}
                  maxLength={128}
                />
                <button
                  type="button"
                  className="pw-toggle"
                  onClick={() => setShowPassword((s) => !s)}
                >
                  {showPassword ? <T line>Hide</T> : <T line>Show</T>}<span className="sr-only">{' '}{say('password')}</span>
                </button>
              </div>
              {withCode && (
                <span className={`field-hint${password.length >= 8 ? ' ok' : ''}`}>
                  {password.length >= 8 ? <Icon name="check" size={14} /> : null}<Bi line bn="কমপক্ষে ৮ অক্ষর" en="At least 8 characters" />
                </span>
              )}
            </div>
          )}

          {step === 'register' && (
            <label className="field">
              <Bi line bn="আপনার নাম" en="Your name (optional)" />
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
            </label>
          )}
        </div>

        {problem}

        <button type="submit" className="btn primary block" disabled={busy || !ready}>
          {busy ? <T>Please wait…</T>
            : step === 'number' ? <T>Continue</T>
              : step === 'password' ? <Bi bn="লগইন" en="Sign in" />
                : step === 'register' ? <Bi bn="অ্যাকাউন্ট খুলুন" en="Create account" />
                  : <Bi bn="সেভ করে ঢুকুন" en="Save and sign in" />}
        </button>

        {withCode && (
          <div className="login-links">
            <button type="button" className="link-btn" disabled={busy || cooldown > 0} onClick={() => void run(() => text(step))}>
              {cooldown > 0 ? <Bi line bn={`${bnNum(cooldown)} সেকেন্ড পরে আবার কোড`} en={`Resend code in ${cooldown}s`} /> : <T line>Resend code</T>}
            </button>
          </div>
        )}
      </form>
      {step === 'number' ? <QuickDemo /> : null}
    </LoginFrame>
  );
}

/** The page that sent the visitor here, if it is one of ours. */
function nextParam() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}
