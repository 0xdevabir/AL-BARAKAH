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
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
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

  const send = () => run(async () => {
    const p = normalisePhone(phone);
    if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
    await api.requestOtp(p);
    setPhone(p);
    setCode('');
    setStep('code');
    setResendIn(45);
  });

  const verify = (c = code) => run(async () => {
    const u = await api.verifyOtp(phone, c);
    if (u.role !== 'PARTNER') {
      await api.logout();
      throw new Error(`This number is not on ${brand ? brandName(brand) : 'this centre'}’s team. Ask your centre’s owner to add you.`);
    }
    haptic('success');
    router.replace('/desk');
  });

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
        <h1>{step === 'phone' ? 'Sign in' : 'Enter the code'}</h1>
        <p className="muted">
          {step === 'phone' ? 'Use the phone number your centre registered for you.' : <>We sent a 6-digit code to <strong className="mono">{phone}</strong>.</>}
        </p>
        {brand && !brand.isActive ? <p className="notice bad small">This desk is paused. You can sign in to see past sessions, but cannot send new patients.</p> : null}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            void (step === 'phone' ? send() : verify());
          }}
        >
          {step === 'phone' ? (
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
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(v);
                  // The sixth digit signs in straight away.
                  if (v.length === 6 && !busy) void verify(v);
                }}
              />
            </label>
          )}
          {error ? <p className="error" role="alert">{error}</p> : null}
          <button className="btn primary block brand-btn" disabled={busy || (step === 'code' && code.length < 6)}>
            {busy ? 'Please wait…' : step === 'phone' ? 'Send code' : 'Sign in'}
          </button>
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
