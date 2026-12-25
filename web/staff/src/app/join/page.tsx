'use client';

import { formatTk } from '@albarakah/domain';
import { ApiError, CodeBoxes, DoctorPortrait, haptic, plural, Skeleton } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { toSignIn } from '@/lib/portal';
import { message } from '@/lib/app';
import { CHANNEL, type Channel } from '@/lib/doctor';

interface Invite {
  name: string; email: string; bmdcNo: string; specialty: string; feePoisha: number | null;
  channels: Channel[]; expiresAt: string; invitedBy: string;
}
type Step = 'loading' | 'invalid' | 'welcome' | 'phone' | 'code';

/** The card grows or shrinks to its new contents instead of jumping. */
function useGrow() {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(0);
  const run = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = run.current?.playState === 'running' ? el.offsetHeight : last.current;
    run.current?.cancel();
    const to = el.offsetHeight;
    last.current = to;
    if (!from || Math.abs(from - to) < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    run.current = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  });
  return ref;
}

function normalisePhone(raw: string) {
  const d = raw.replace(/\D/g, '');
  if (/^01\d{9}$/.test(d)) return `+88${d}`;
  if (/^8801\d{9}$/.test(d)) return `+${d}`;
  return null;
}

/**
 * Where the invitation email lands. The token sits in the URL fragment, so it never reaches a server log.
 * The doctor confirms the mobile number they will sign in with, and the account is created on the spot.
 */
export default function JoinPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [step, setStepOnly] = useState<Step>('loading');
  const [turn, setTurn] = useState<'on' | 'back' | undefined>();
  const setStep = (to: Step, way?: 'on' | 'back') => { setTurn(way); setError(null); setStepOnly(to); };
  const [problem, setProblem] = useState<{ title: string; body: string } | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [wrongCode, setWrongCode] = useState(false);
  const [showPass, setShowPass] = useState(false);
  const passRef = useRef<HTMLInputElement>(null);
  const card = useGrow();

  useEffect(() => {
    const t = window.location.hash.replace(/^#/, '').trim();
    setToken(t);
    if (!t) {
      setProblem({ title: 'This link is incomplete', body: 'Open the invitation straight from your email, or ask the BarakaBari team to send it again.' });
      setStep('invalid');
      return;
    }
    api.get<Invite>(`/auth/doctor-invite/${encodeURIComponent(t)}`)
      .then((inv) => {
        setInvite(inv);
        setStep('welcome');
      })
      .catch((e) => {
        const used = e instanceof ApiError && e.code === 'INVITE_USED';
        setProblem({ title: used ? 'Already set up' : e instanceof ApiError && e.code === 'INVITE_EXPIRED' ? 'This invitation has expired' : 'This link isn’t valid', body: message(e) });
        setStep('invalid');
      });
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      haptic('warning');
      setError(message(e));
      setBusy(false);
    }
  }

  const sendCode = () => run(async () => {
    const p = normalisePhone(phone);
    if (!p) throw new Error('Enter a Bangladeshi mobile number, like 01712 345678.');
    await api.post(`/auth/doctor-invite/${encodeURIComponent(token)}/otp`, { phone: p });
    setPhone(p);
    setCode('');
    setWrongCode(false);
    haptic('light');
    setStep('code', 'on');
    setBusy(false);
    setResendIn(45);
  });

  const accept = () => run(async () => {
    await api.acceptDoctorInvite(token, phone, code, password).catch((e) => {
      if (e instanceof ApiError && e.code.startsWith('OTP')) setWrongCode(true);
      throw e;
    });
    haptic('success');
    // Replaces this page in history, so Back doesn't reopen a used link. The button stays busy until the next page opens.
    router.replace('/onboarding');
  });

  const daysLeft = invite ? Math.max(0, Math.ceil((new Date(invite.expiresAt).getTime() - Date.now()) / 86_400_000)) : 0;

  return (
    <main className="login">
      <div className="login-card join-card screen" ref={card}>
        <div className="login-mark" aria-hidden="true">+</div>

        {step === 'loading' ? (
          <div className="stack">
            <Skeleton h={28} />
            <Skeleton h={90} r={20} />
          </div>
        ) : null}

        {step === 'invalid' && problem ? (
          <div className="stack">
            <h1 className="login-title">{problem.title}</h1>
            <p className="muted">{problem.body}</p>
            <button type="button" className="btn primary block" onClick={() => toSignIn()}>Go to sign in</button>
          </div>
        ) : null}

        {invite && step === 'welcome' ? (
          <div className="stack turn" key="welcome" data-turn={turn}>
            <h1 className="login-title">Welcome, {invite.name}</h1>
            <p className="muted small login-sub">{invite.invitedBy || 'The BarakaBari team'} invited you to consult on BarakaBari.</p>
            <div className="join-hero">
              <div className="join-who">
                <DoctorPortrait d={{ id: invite.bmdcNo, name: invite.name, photoUrl: '' }} eager />
                <span>
                  <strong>{invite.specialty}</strong>
                  <span className="muted small">BMDC {invite.bmdcNo}</span>
                </span>
              </div>
              <div className="join-facts">
                {invite.channels.map((c) => <span key={c}>{CHANNEL[c]}</span>)}
                {invite.feePoisha !== null ? <span>{formatTk(invite.feePoisha)} per consult</span> : null}
              </div>
            </div>
            <ol className="join-todo">
              <li>Confirm the mobile number you’ll sign in with</li>
              <li>Add your photo, qualifications and bio</li>
              <li>Choose your hours and go live</li>
            </ol>
            <button type="button" className="btn primary block" onClick={() => { haptic('light'); setStep('phone', 'on'); }}>Get started</button>
            <p className="muted small" style={{ textAlign: 'center', textWrap: 'balance' }}>Invitation for {invite.email}, valid {daysLeft > 1 ? `for ${plural(daysLeft, 'day')}` : 'until tomorrow'}</p>
          </div>
        ) : null}

        {invite && (step === 'phone' || step === 'code') ? (
          <form className="stack turn" key={step} data-turn={turn} onSubmit={(e) => { e.preventDefault(); void (step === 'phone' ? sendCode() : accept()); }}>
            <h1 className="login-title">{step === 'phone' ? 'Your sign-in number' : 'Enter the code'}</h1>
            <p className="muted small login-sub">
              {step === 'phone'
                ? 'You’ll sign in to BarakaBari with this mobile number. We’ll text it a code.'
                : <>We sent a 6-digit code to <strong className="mono">{phone}</strong>. Enter it and choose your password.</>}
            </p>
            {step === 'phone' ? (
              <label className="field">
                <span>Mobile number</span>
                <input className="input" inputMode="tel" autoComplete="tel" placeholder="01712 345678" value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
              </label>
            ) : (
              <>
                <CodeBoxes
                  label="6-digit code"
                  value={code}
                  bad={wrongCode}
                  autoFocus
                  onChange={(v) => {
                    setCode(v);
                    setWrongCode(false);
                    if (v.length === 6 && !password) passRef.current?.focus();
                  }}
                />
                <label className="field">
                  <span className="row between">Password <button type="button" className="linkish" onClick={() => setShowPass(!showPass)}>{showPass ? 'Hide' : 'Show'}</button></span>
                  <input
                    ref={passRef}
                    className="input"
                    aria-label="Password"
                    type={showPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <span className="muted small">At least 8 characters. You’ll sign in with your number and this password.</span>
                </label>
              </>
            )}
            {error ? <p className="error" role="alert">{error}</p> : null}
            <button className="btn primary block" disabled={busy || (step === 'code' && (code.length !== 6 || password.length < 8))}>
              {busy ? 'Please wait…' : step === 'phone' ? 'Send code' : 'Create my account'}
            </button>
            <div className="row between">
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => setStep(step === 'code' ? 'phone' : 'welcome', 'back')}>Back</button>
              {step === 'code' ? (
                <button type="button" className="btn ghost small" disabled={resendIn > 0 || busy} onClick={() => void sendCode()}>
                  {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
                </button>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
    </main>
  );
}
