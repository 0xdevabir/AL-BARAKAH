'use client';

import { ApiError } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BrandLockup } from '@/components/BrandLockup';
import { useApi } from '@/lib/api';

/** login: phone + password. register / reset: the SMS code proves the number, then a password is set. */
type Mode = 'login' | 'register' | 'reset';

const COPY: Record<Mode, { title: string; blurb: string }> = {
  login: { title: 'Sign in', blurb: 'Use your mobile number and password.' },
  register: { title: 'Create account', blurb: 'We text a code once to verify your number, then you choose a password.' },
  reset: { title: 'Reset password', blurb: 'We text a code to your number so you can choose a new password.' },
};

export default function LoginPage() {
  const { api } = useApi();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [phone, setPhone] = useState('+880');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function switchTo(next: Mode) {
    setMode(next);
    setSent(false);
    setCode('');
    setPassword('');
    setError(null);
  }

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  const signIn = () =>
    run(async () => {
      await api.login(phone, password);
      router.replace(nextPath('/account'));
    }, 'Could not sign in.');

  const sendCode = () =>
    run(async () => {
      await api.requestOtp(phone, mode === 'reset' ? 'reset' : 'register');
      setSent(true);
    }, 'Could not send the code.');

  const finish = () =>
    run(async () => {
      if (mode === 'register') await api.register(phone, code, password, name.trim() || undefined);
      else await api.resetPassword(phone, code, password);
      router.replace(nextPath('/account'));
    }, 'Could not verify the code.');

  const demo = () =>
    run(async () => {
      await api.demoLogin('CUSTOMER');
      router.replace(nextPath('/'));
    }, 'Demo login is unavailable.');

  function submit() {
    if (busy) return;
    if (mode === 'login') void signIn();
    else if (!sent) void sendCode();
    else void finish();
  }

  const needsPassword = mode === 'login' || sent;
  const ready = mode === 'login' ? password.length > 0 : !sent || (code.length === 6 && password.length >= 8);

  return (
    <div className="login-screen">
      <div>
        <BrandLockup size={30} />
        <h1 className="title">{COPY[mode].title}</h1>
        <p className="muted">{sent ? <>We sent a 6-digit code to <strong>{phone}</strong>.</> : COPY[mode].blurb}</p>
      </div>

      <form
        className="login-panel"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="field">
          Phone
          <input
            className="input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            autoComplete="tel"
            autoFocus
            disabled={sent}
          />
        </label>
        {sent && (
          <label className="field">
            Code
            <input
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
          </label>
        )}
        {sent && mode === 'register' && (
          <label className="field">
            Your name
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={80} />
          </label>
        )}
        {needsPassword && (
          <label className="field">
            {mode === 'login' ? 'Password' : 'New password'}
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? undefined : 8}
              maxLength={128}
            />
            {mode !== 'login' && <span className="muted small">At least 8 characters.</span>}
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button type="submit" className="btn primary block" disabled={busy || !ready}>
          {busy
            ? 'Please wait…'
            : mode === 'login'
              ? 'Sign in'
              : !sent
                ? 'Send code'
                : mode === 'register'
                  ? 'Create account'
                  : 'Save new password'}
        </button>

        {mode === 'login' ? (
          <>
            <button type="button" className="btn ghost block" disabled={busy} onClick={() => switchTo('reset')}>
              Forgot password?
            </button>
            <button type="button" className="btn ghost block" disabled={busy} onClick={() => switchTo('register')}>
              First time here? Create an account
            </button>
          </>
        ) : (
          <>
            {sent && (
              <button type="button" className="btn ghost block" disabled={busy} onClick={() => switchTo(mode)}>
                Change number
              </button>
            )}
            <button type="button" className="btn ghost block" disabled={busy} onClick={() => switchTo('login')}>
              Back to sign in
            </button>
          </>
        )}
        <button type="button" className="btn ghost block" disabled={busy} onClick={() => void demo()}>
          Continue as demo customer
        </button>
      </form>
    </div>
  );
}

/** Where to go after signing in: the page that sent the customer here, if it is one of ours. */
function nextPath(fallback: string) {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/(?![/\\])/.test(next) ? next : fallback;
}
