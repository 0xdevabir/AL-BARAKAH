'use client';

import { haptic } from '@albarakah/ui';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { api, useApi, useGet } from '@/lib/api';
import { applyBrand, type Brand, brandName, normalisePhone, rememberSlug } from '@/lib/brand';

/** The partner's own sign-in page, in its colours and with its logo: partners.<domain>/<slug>. */
export default function PartnerSignIn() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, ready } = useApi();
  const { data: brand, error: brandError } = useGet<Brand>(`/partner/brand/${encodeURIComponent(slug)}`, { staleMs: 300_000 });
  // login: number + password. phone → code: SMS only for first-time setup ('register') or a forgotten password ('reset').
  const [step, setStep] = useState<'login' | 'phone' | 'code'>('login');
  const [purpose, setPurpose] = useState<'register' | 'reset'>('register');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (brand) {
      applyBrand(brand);
      rememberSlug(brand.slug);
      document.title = `${brandName(brand)} · Doctor desk`;
    }
  }, [brand]);

  useEffect(() => {
    if (ready && user?.role === 'PARTNER') router.replace('/desk');
  }, [ready, user, router]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (step === 'code') setTimeout(() => codeRef.current?.focus(), 80);
  }, [step]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      haptic('warning');
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const startVerify = (p: 'register' | 'reset') => {
    setPurpose(p);
    setPassword('');
    setCode('');
    setError('');
    setStep('phone');
  };

  const backToLogin = () => {
    setPassword('');
    setCode('');
    setError('');
    setStep('login');
  };

  const send = () => run(async () => {
    const p = normalisePhone(phone);
    if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
    await api.requestOtp(p, purpose);
    setPhone(p);
    setCode('');
    setStep('code');
    setResendIn(45);
  });

  const signIn = () => run(async () => {
    const p = normalisePhone(phone);
    if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
    setPhone(p);
    await enter(await api.login(p, password));
  });

  const verify = () => run(async () => {
    const u = purpose === 'register' ? await api.register(phone, code, password) : await api.resetPassword(phone, code, password);
    await enter(u);
  });

  const enter = async (u: { role: string }) => {
    if (u.role !== 'PARTNER') {
      await api.logout();
      throw new Error(`This number is not on ${brand ? brandName(brand) : 'this centre'}’s team. Ask your centre’s owner to add you.`);
    }
    haptic('success');
    router.replace('/desk');
  };

  const canSubmit =
    step === 'login' ? phone.trim() !== '' && password !== ''
    : step === 'phone' ? phone.trim() !== ''
    : code.length === 6 && password.length >= 8;

  if (brandError) {
    return (
      <main className="auth">
        <section className="auth-card rise">
          <span className="auth-mark" aria-hidden="true">?</span>
          <h1>Portal not found</h1>
          <p className="muted">There is no medical partner at <span className="mono">partners/{slug}</span>. Check the address in your welcome message.</p>
          <button type="button" className="btn block" onClick={() => { try { localStorage.removeItem('partner:last-slug'); } catch { /* */ } router.replace('/'); }}>Try another address</button>
        </section>
      </main>
    );
  }

  return (
    <main className="auth branded">
      <div className="auth-art" aria-hidden="true">
        <span className="auth-orb a" /><span className="auth-orb b" />
      </div>
      <section className="auth-side rise" aria-hidden={!brand}>
        {brand ? (
          <>
            <BrandMark brand={brand} size={64} />
            <h2>{brandName(brand)}</h2>
            {brand.tagline ? <p className="auth-tagline">{brand.tagline}</p> : null}
            <p className="auth-welcome">{brand.welcomeText || `${brand.patientNoun}s can see a verified doctor on video right here at the centre. A doctor joins within minutes and the prescription is ready to print.`}</p>
            <ul className="auth-points">
              <li>BMDC-registered doctors</li>
              <li>Video call in minutes</li>
              <li>Printable prescription</li>
            </ul>
          </>
        ) : <span className="skel" style={{ width: 220, height: 160, borderRadius: 24 }} />}
      </section>

      <section className="auth-card rise" style={{ animationDelay: '80ms' }}>
        {brand ? <BrandMark brand={brand} size={48} className="auth-card-mark" /> : null}
        <p className="eyebrow">Doctor desk</p>
        <h1>{step === 'login' ? 'Sign in' : step === 'code' ? 'Enter the code' : purpose === 'register' ? 'First-time setup' : 'Reset password'}</h1>
        <p className="muted">
          {step === 'login' && 'Use the phone number your centre registered for you, and your password.'}
          {step === 'phone' && purpose === 'register' && 'Signing in for the first time? We’ll text your number a code once, then you choose a password.'}
          {step === 'phone' && purpose === 'reset' && 'We’ll text your number a code so you can choose a new password.'}
          {step === 'code' && <>We sent a 6-digit code to <strong className="mono">{phone}</strong>. Enter it and choose a password.</>}
        </p>
        {brand && !brand.isActive ? <p className="notice bad small">This desk is paused. You can sign in to see past sessions, but cannot send new patients.</p> : null}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy || !canSubmit) return;
            void (step === 'login' ? signIn() : step === 'phone' ? send() : verify());
          }}
        >
          {step === 'login' || step === 'phone' ? (
            <label className="field">
              Mobile number
              <input className="input" inputMode="tel" autoComplete="tel" placeholder="01712 345678" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
            </label>
          ) : (
            <label className="field">
              Code
              <input
                ref={codeRef}
                className="input mono code-input"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </label>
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
          <button className="btn primary block brand-btn" disabled={busy || !canSubmit}>
            {busy ? 'Please wait…' : step === 'login' ? 'Sign in' : step === 'phone' ? 'Send code' : 'Save password'}
          </button>
          {step === 'login' ? (
            <div className="row between small">
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => startVerify('register')}>First time here?</button>
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => startVerify('reset')}>Forgot password?</button>
            </div>
          ) : null}
          {step === 'phone' ? (
            <button type="button" className="btn ghost small" disabled={busy} onClick={backToLogin}>Back to sign in</button>
          ) : null}
          {step === 'code' ? (
            <div className="row between small">
              <button type="button" className="btn ghost small" onClick={() => setStep('phone')}>Change number</button>
              <button type="button" className="btn ghost small" disabled={resendIn > 0 || busy} onClick={() => void send()}>
                {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
              </button>
            </div>
          ) : null}
        </form>
        <p className="powered">Powered by <b>BarakaBari</b></p>
      </section>
    </main>
  );
}
