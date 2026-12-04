'use client';

import { haptic, toast } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { homeFor, message } from '@/lib/app';
import { PORTALS, portalForHost, portalUrlForRole, rolesForHost } from '@/lib/portal';

/**
 * login: phone + password.
 * phone → code: the SMS code is only used to verify a number the first time (purpose 'register',
 * which is also how staff an admin added set their password) or to reset a forgotten password.
 */
type Step = 'login' | 'phone' | 'code' | 'totp-setup' | 'totp';
type Purpose = 'register' | 'reset';

const DEMO_LABEL: Record<string, string> = { ADMIN: 'Admin', RIDER: 'Rider', DOCTOR: 'Doctor' };

function normalisePhone(raw: string) {
  const d = raw.replace(/\D/g, '');
  if (/^01\d{9}$/.test(d)) return `+88${d}`;
  if (/^8801\d{9}$/.test(d)) return `+${d}`;
  return null;
}

export default function StaffLoginPage() {
  const { user, ready } = useApi();
  const router = useRouter();
  const [step, setStep] = useState<Step>('login');
  const [purpose, setPurpose] = useState<Purpose>('register');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [demoRoles, setDemoRoles] = useState<string[]>([]);
  const codeRef = useRef<HTMLInputElement>(null);
  // Which portal this domain opens (admin., doctors., riders.), and so which roles may sign in here.
  const [host, setHost] = useState('');
  useEffect(() => setHost(window.location.host), []);
  const STAFF = rolesForHost(host);
  const portal = portalForHost(host);
  const copy = portal ? PORTALS[portal] : null;

  /** A staff member on the wrong domain: point them to theirs instead of a dead end. */
  async function elsewhere(role: string) {
    const to = portalUrlForRole(role, window.location.host);
    await api.logout();
    if (to) throw new Error(`This is the ${copy?.title.replace(' sign in', '').toLowerCase()} portal. Sign in at ${to.replace('https://', '')} instead.`);
    throw new Error('This number is not a staff account.');
  }

  // Already signed in (fully): skip the form.
  useEffect(() => {
    if (!ready || !user || !host) return;
    if (!STAFF.has(user.role)) return;
    if (user.role === 'ADMIN' && !user.mfa) {
      void toTotp(user.totpEnabled);
      return;
    }
    router.replace(homeFor(user.role));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user, host]);

  useEffect(() => {
    api
      .get<{ roles: string[] }>('/auth/demo-accounts')
      .then((r) => setDemoRoles((r.roles ?? []).filter((x) => rolesForHost(window.location.host).has(x))))
      .catch(() => setDemoRoles([]));
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (step === 'code' || step === 'totp' || step === 'totp-setup') setTimeout(() => codeRef.current?.focus(), 60);
  }, [step]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      haptic('warning');
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  async function toTotp(enabled?: boolean) {
    setCode('');
    if (enabled) {
      setStep('totp');
      return;
    }
    try {
      setSetup(await api.totpSetup());
      setStep('totp-setup');
    } catch {
      setStep('totp');
    }
  }

  function startVerify(p: Purpose) {
    setPurpose(p);
    setPassword('');
    setCode('');
    setError(null);
    setStep('phone');
  }

  function backToLogin() {
    setPassword('');
    setCode('');
    setError(null);
    setStep('login');
  }

  /** After any sign-in: wrong portal → point elsewhere; admin → second factor; else home. */
  async function signedIn(u: { role: string; mfa?: boolean; totpEnabled?: boolean }) {
    if (!STAFF.has(u.role)) await elsewhere(u.role);
    if (u.role === 'ADMIN' && !u.mfa) await toTotp(u.totpEnabled);
    else router.replace(homeFor(u.role));
  }

  const signIn = () =>
    run(async () => {
      const p = normalisePhone(phone);
      if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
      setPhone(p);
      await signedIn(await api.login(p, password));
    });

  const sendOtp = () =>
    run(async () => {
      const p = normalisePhone(phone);
      if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
      await api.requestOtp(p, purpose);
      setPhone(p);
      setCode('');
      setStep('code');
      setResendIn(45);
    });

  const verifyCode = () =>
    run(async () => {
      const u = purpose === 'register' ? await api.register(phone, code, password) : await api.resetPassword(phone, code, password);
      toast(purpose === 'register' ? 'Password set' : 'Password changed');
      await signedIn(u);
    });

  const verifyTotp = () =>
    run(async () => {
      const u = await api.totpVerify(code);
      toast('Two-factor verified');
      router.replace(homeFor(u.role));
    });

  const demo = (role: string) =>
    run(async () => {
      await api.demoLogin(role);
      const u = api.user;
      if (u?.role === 'ADMIN' && !u.mfa) await toTotp(u.totpEnabled);
      else router.replace(homeFor(role));
    });

  const codeLen = 6;
  const title =
    step === 'login' ? (copy?.title ?? 'Staff sign in')
    : step === 'phone' ? (purpose === 'register' ? 'First-time setup' : 'Reset password')
    : step === 'code' ? 'Enter the code'
    : step === 'totp-setup' ? 'Set up two-factor'
    : 'Authenticator code';
  const canSubmit =
    step === 'login' ? phone.trim() !== '' && password !== ''
    : step === 'phone' ? phone.trim() !== ''
    : step === 'code' ? code.length === codeLen && password.length >= 8
    : code.length === codeLen;

  return (
    <div className="login">
      <div className="login-card screen">
        <div className="login-mark" aria-hidden="true">+</div>
        <h1 className="login-title">{title}</h1>
        <p className="muted small login-sub">
          {step === 'login' && (copy?.blurb ?? 'Admins, riders and doctors sign in with their registered phone and password.')}
          {step === 'phone' && purpose === 'register' && 'Signing in for the first time? We’ll text your registered number a code once, then you choose a password.'}
          {step === 'phone' && purpose === 'reset' && 'We’ll text your number a code so you can choose a new password.'}
          {step === 'code' && <>We sent a 6-digit code to <strong className="mono">{phone}</strong>. Enter it and choose a password.</>}
          {step === 'totp-setup' && 'Admin accounts need an authenticator app. Add this key, then enter the 6-digit code it shows.'}
          {step === 'totp' && 'Open your authenticator app and enter the current code for BarakaBari.'}
        </p>

        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || !canSubmit) return;
            if (step === 'login') void signIn();
            else if (step === 'phone') void sendOtp();
            else if (step === 'code') void verifyCode();
            else void verifyTotp();
          }}
        >
          {step === 'login' || step === 'phone' ? (
            <label className="field">
              Mobile number
              <input
                className="input"
                inputMode="tel"
                autoComplete="tel"
                placeholder="01712 345678"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoFocus
              />
            </label>
          ) : (
            <>
              {step === 'totp-setup' && setup ? (
                <div className="group">
                  <div className="stack" style={{ gap: 6, alignItems: 'stretch' }}>
                    <span className="muted small">Setup key</span>
                    <code className="mono secret">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => {
                          void navigator.clipboard?.writeText(setup.secret).then(() => toast('Key copied', 'info'));
                        }}
                      >
                        Copy key
                      </button>
                      <a className="btn small ghost" href={setup.otpauthUrl}>
                        Open in authenticator
                      </a>
                    </div>
                  </div>
                </div>
              ) : null}
              <input
                ref={codeRef}
                className="input otp-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={codeLen}
                placeholder="••••••"
                aria-label="Code"
                value={code}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, codeLen);
                  setCode(v);
                }}
              />
            </>
          )}

          {step === 'login' || step === 'code' ? (
            <label className="field">
              {step === 'login' ? 'Password' : 'New password'}
              <input
                className="input"
                type="password"
                autoComplete={step === 'login' ? 'current-password' : 'new-password'}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {step === 'code' ? <span className="muted small">At least 8 characters.</span> : null}
            </label>
          ) : null}

          {error ? <p className="error" role="alert">{error}</p> : null}

          <button className="btn primary block" disabled={busy || !canSubmit}>
            {busy ? 'Please wait…' : step === 'login' ? 'Sign in' : step === 'phone' ? 'Send code' : step === 'code' ? 'Save password' : 'Continue'}
          </button>

          {step === 'login' ? (
            <div className="row between">
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => startVerify('register')}>
                First time here?
              </button>
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => startVerify('reset')}>
                Forgot password?
              </button>
            </div>
          ) : null}
          {step === 'phone' ? (
            <button type="button" className="btn ghost small" disabled={busy} onClick={backToLogin}>
              Back to sign in
            </button>
          ) : null}
          {step === 'code' ? (
            <div className="row between">
              <button type="button" className="btn ghost small" onClick={() => setStep('phone')}>
                Change number
              </button>
              <button type="button" className="btn ghost small" disabled={resendIn > 0 || busy} onClick={() => void sendOtp()}>
                {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
              </button>
            </div>
          ) : null}
          {step === 'totp-setup' ? (
            <button type="button" className="btn ghost small" onClick={() => setStep('totp')}>
              I already set this up
            </button>
          ) : null}
        </form>

        {step === 'login' && demoRoles.length ? (
          <div className="stack demo">
            <p className="group-label" style={{ margin: '8px 0 0' }}>Demo accounts</p>
            <div className="row wrap" style={{ gap: 8 }}>
              {demoRoles.map((r) => (
                <button key={r} type="button" className="btn small grow" disabled={busy} onClick={() => void demo(r)}>
                  {DEMO_LABEL[r] ?? r}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
