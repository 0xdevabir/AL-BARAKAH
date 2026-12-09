'use client';

import { haptic, toast } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { homeFor, message } from '@/lib/app';
import { toOwnSite, toSignIn } from '@/lib/portal';

/**
 * Everyone signs in once at /login (the store's page), which sends each account to its own portal. Admins land
 * here first for their authenticator code; anyone else who opens this page is sent on to where they belong.
 */
type Step = 'wait' | 'totp-setup' | 'totp';

const STAFF = new Set(['ADMIN', 'DOCTOR', 'RIDER']);

/** The page that sent the admin here, if it is an admin page. */
function nextAdminPath() {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && /^\/admin(\/|\?|$)/.test(next) ? next : '/admin';
}

export default function StaffSignInPage() {
  const { user, ready } = useApi();
  const router = useRouter();
  const [step, setStep] = useState<Step>('wait');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!ready) return;
    if (!user) return toSignIn(nextAdminPath());
    if (!STAFF.has(user.role)) return toOwnSite(user.role);
    if (user.role !== 'ADMIN') return router.replace(homeFor(user.role));
    if (user.mfa) return router.replace(nextAdminPath());
    if (step !== 'wait') return;
    if (user.totpEnabled) {
      setStep('totp');
      return;
    }
    api
      .totpSetup()
      .then((s) => {
        setSetup(s);
        setStep('totp-setup');
      })
      .catch(() => setStep('totp'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user]);

  useEffect(() => {
    if (step !== 'wait') setTimeout(() => codeRef.current?.focus(), 60);
  }, [step]);

  const verifyTotp = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.totpVerify(code);
      toast('Two-factor verified');
      router.replace(nextAdminPath());
    } catch (err) {
      haptic('warning');
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const switchAccount = async () => {
    await api.logout();
    toSignIn();
  };

  if (step === 'wait') {
    return (
      <div className="boot" aria-busy="true">
        <span className="boot-mark">+</span>
      </div>
    );
  }

  const codeLen = 6;
  return (
    <div className="login">
      <div className="login-card screen">
        <div className="login-mark" aria-hidden="true">+</div>
        <h1 className="login-title">{step === 'totp-setup' ? 'Set up two-factor' : 'Authenticator code'}</h1>
        <p className="muted small login-sub">
          {step === 'totp-setup'
            ? 'Admin accounts need an authenticator app. Add this key, then enter the 6-digit code it shows.'
            : 'Open your authenticator app and enter the current code for BarakaBari.'}
        </p>

        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && code.length === codeLen) void verifyTotp();
          }}
        >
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
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, codeLen))}
          />

          {error ? <p className="error" role="alert">{error}</p> : null}

          <button className="btn primary block" disabled={busy || code.length !== codeLen}>
            {busy ? 'Please wait…' : 'Continue'}
          </button>

          <div className="row between">
            {step === 'totp-setup' ? (
              <button type="button" className="btn ghost small" onClick={() => setStep('totp')}>
                I already set this up
              </button>
            ) : <span />}
            <button type="button" className="btn ghost small" disabled={busy} onClick={() => void switchAccount()}>
              Use another account
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
