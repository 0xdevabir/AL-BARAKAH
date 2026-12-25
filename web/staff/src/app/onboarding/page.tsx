'use client';

import { DoctorCard, DoctorPortrait, DoctorProfileView, haptic, invalidate, Segmented, Skeleton, toast, Icon, plural } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AboutFields, bodyFrom, CallFields, formFrom, phoneBad, PhotoPicker, previewOf, type ProfileForm,
} from '@/components/DoctorProfileFields';
import { api, useApi, useGet } from '@/lib/api';
import { toSignIn } from '@/lib/portal';
import { message } from '@/lib/app';
import { CHANNEL, type DoctorMe, type Window, WEEKDAYS } from '@/lib/doctor';

const WORK = [6, 0, 1, 2, 3, 4];
// Specialists may offer 2 to 4 hours a day, so every pattern stays inside that.
const HOURS: { id: string; name: string; sub: string; days: number[]; windows: [number, number][] }[] = [
  { id: 'eve', name: 'Evenings', sub: 'Sat–Thu, 5–9 pm', days: WORK, windows: [[17, 21]] },
  { id: 'morn', name: 'Mornings', sub: 'Sat–Thu, 9 am–1 pm', days: WORK, windows: [[9, 13]] },
  { id: 'split', name: 'Split day', sub: 'Sat–Thu, 10–12 and 6–8', days: WORK, windows: [[10, 12], [18, 20]] },
  { id: 'wknd', name: 'Weekends', sub: 'Fri and Sat, 10\u00a0am\u2060–\u20602\u00a0pm', days: [5, 6], windows: [[10, 14]] },
];
const STEPS = ['About you', 'Calls', 'Hours', 'Go live'] as const;

const hoursLine = (w: Window[]) => {
  const days = [...new Set(w.map((x) => x.weekday))];
  return `${plural(days.length, 'day')} a week, ${plural(Math.round(w.reduce((n, x) => n + x.endMinute - x.startMinute, 0) / 60), 'hour')} in total`;
};

const list = (names: string[]) => new Intl.ListFormat('en').format(names);

const DAY_FROM = 8 * 60;
const DAY_TO = 22 * 60;
const pct = (m: number) => ((Math.min(DAY_TO, Math.max(DAY_FROM, m)) - DAY_FROM) / (DAY_TO - DAY_FROM)) * 100;

/** The week as patients can book it. Every day keeps two blocks, so a new pattern reshapes the old one. */
function Week({ windows }: { windows: { weekday: number; startMinute: number; endMinute: number }[] }) {
  return (
    <div className="ob-week" aria-hidden="true">
      <div className="ob-week-times">{[9, 13, 17, 21].map((h) => <span key={h} style={{ top: `${pct(h * 60)}%` }}>{h > 12 ? h - 12 : h} {h >= 12 ? 'pm' : 'am'}</span>)}</div>
      {[6, 0, 1, 2, 3, 4, 5].map((d) => {
        const own = windows.filter((w) => w.weekday === d).sort((a, b) => a.startMinute - b.startMinute);
        return (
          <div key={d} className={own.length ? 'ob-week-day on' : 'ob-week-day'}>
            <div>
              {[own[0], own[1] ?? own[0]].map((w, i) => (
                <i key={i} style={w ? { top: `${pct(w.startMinute)}%`, bottom: `${100 - pct(w.endMinute)}%` } : { top: '50%', bottom: '50%', opacity: 0 }} />
              ))}
            </div>
            <span>{WEEKDAYS[d]!.slice(0, 3)}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * First-run setup for an invited doctor: profile, call links, hours, then a preview of the store card
 * before going live. Each step saves as it goes, so leaving halfway loses nothing.
 */
export default function DoctorOnboarding() {
  const router = useRouter();
  const { user, ready } = useApi();
  const isDoctor = user?.role === 'DOCTOR';
  const { data: me, pending, error } = useGet<DoctorMe>(isDoctor ? '/doctor/me' : null);
  const [f, setF] = useState<ProfileForm | null>(null);
  const [step, setStepOnly] = useState(0);
  const [turn, setTurn] = useState<'on' | 'back' | undefined>();
  const [live, setLive] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const [preset, setPreset] = useState<string | null>(null);
  const [slot, setSlot] = useState<'15' | '20' | '30'>('20');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'card' | 'profile'>('card');

  useEffect(() => {
    if (ready && !isDoctor) toSignIn('/onboarding');
  }, [ready, isDoctor, router]);

  // Resume where the doctor left off.
  useEffect(() => {
    if (!me || f) return;
    if (me.onboardedAt) {
      router.replace('/doctor');
      return;
    }
    const form = formFrom(me);
    setF(form);
    const aboutDone = !!form.qualifications.trim() && form.bio.trim().length >= 30;
    const callsDone = !me.channels.includes('WHATSAPP') || !!me.whatsapp;
    setStepOnly(!aboutDone ? 0 : !callsDone ? 1 : !me.availability.length ? 2 : 3);
  }, [me, f, router]);

  function setStep(to: number) {
    setTurn(to > step ? 'on' : 'back');
    setStepOnly(to);
    window.scrollTo({ top: 0 });
  }
  // A new step is announced and read from its heading.
  useEffect(() => { if (turn) title.current?.focus({ preventScroll: true }); }, [step, turn]);

  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => setF((prev) => (prev ? { ...prev, [k]: v } : prev));

  const blocker = useMemo(() => {
    if (!f || !me) return null;
    if (step === 0) {
      if (f.name.trim().length < 2) return 'Add your name';
      if (!f.qualifications.trim()) return 'Add your qualifications';
      if (f.bio.trim().length < 30) return 'Write a little more about yourself';
    }
    if (step === 1) {
      if (me.channels.includes('WHATSAPP') && (!f.whatsapp.trim() || phoneBad(f.whatsapp))) return 'Add your WhatsApp number';
    }
    if (step === 2 && !preset && !me.availability.length) return 'Choose when you can consult';
    return null;
  }, [f, me, step, preset]);

  async function next() {
    if (!f || !me || blocker) return;
    setBusy(true);
    try {
      if (step <= 1) await api.put('/doctor/profile', bodyFrom(f));
      if (step === 2 && preset) {
        const p = HOURS.find((h) => h.id === preset)!;
        const windows = p.days.flatMap((weekday) => p.windows.map(([s, e]) => ({ weekday, startMinute: s * 60, endMinute: e * 60, slotMinutes: Number(slot) })));
        await api.put('/doctor/availability', { windows });
      }
      if (step === 3) {
        await api.post('/doctor/onboarding/complete');
        haptic('success');
        invalidate('/doctor/me');
        invalidate('/doctor/summary');
        setLive(true);
        window.scrollTo({ top: 0 });
        return;
      }
      invalidate('/doctor/me');
      haptic('light');
      setStep(step + 1);
    } catch (e) {
      haptic('warning');
      toast(message(e), 'bad');
    } finally {
      setBusy(false);
    }
  }

  if (!ready || !isDoctor || pending || !me || !f) {
    return (
      <main className="ob">
        <div className="ob-card">{error ? <p className="error">{error.message}</p> : <><Skeleton h={34} /><Skeleton h={40} w="70%" /><Skeleton h={116} r={22} /><Skeleton h={52} r={14} /><Skeleton h={52} r={14} /></>}</div>
      </main>
    );
  }

  const preview = previewOf(me, f);
  const firstName = f.name.replace(/^Dr\.?\s*/i, '').split(/\s+/)[0] || 'Doctor';

  if (live) {
    return (
      <main className="ob">
        <div className="ob-live">
          <div className="ob-live-face">
            <DoctorPortrait d={{ id: me.id, name: preview.name, photoUrl: preview.photoUrl }} eager />
            <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="57" pathLength="1" /></svg>
            <span className="ob-live-ok"><Icon name="check" size={22} /></span>
          </div>
          <h1 className="ob-title">You’re live, {firstName}</h1>
          <p className="muted">Patients can find you and book your open times now. We’ll tell you the moment someone does.</p>
          <button type="button" className="btn primary" onClick={() => router.replace('/doctor')}>Open my day</button>
          <button type="button" className="btn ghost" onClick={() => router.replace('/doctor/availability')}>Fine-tune my hours</button>
        </div>
      </main>
    );
  }

  const chosen = HOURS.find((h) => h.id === preset);
  const week = chosen ? chosen.days.flatMap((weekday) => chosen.windows.map(([s, e]) => ({ weekday, startMinute: s * 60, endMinute: e * 60 }))) : me.availability;

  return (
    <main className="ob">
      <div className="ob-card screen">
        <header className="ob-top">
          <span className="ob-brand">BarakaBari for doctors</span>
          <ol className="ob-steps" aria-label="Setup steps">
            {STEPS.map((s, i) => (
              <li key={s} className={i === step ? 'on' : i < step ? 'done' : undefined}>
                <button type="button" disabled={i > step || busy} aria-current={i === step ? 'step' : undefined} onClick={() => i !== step && setStep(i)}>
                  <b>{i < step ? <Icon name="check" size={14} /> : i + 1}</b><span>{s}</span>
                </button>
              </li>
            ))}
          </ol>
        </header>

        {step === 0 ? (
          <section className="stack turn" key="0" data-turn={turn}>
            <div>
              <h1 className="ob-title" ref={title} tabIndex={-1}>Welcome, {firstName}</h1>
              <p className="muted">Let’s set up the profile patients see when they choose a doctor. About five minutes.</p>
            </div>
            <PhotoPicker id={me.id} name={f.name || me.user.name} photoUrl={f.photoUrl} onChange={(url) => set('photoUrl', url)} />
            <AboutFields f={f} set={set} />
          </section>
        ) : null}

        {step === 1 ? (
          <section className="stack turn" key="1" data-turn={turn}>
            <div>
              <h1 className="ob-title" ref={title} tabIndex={-1}>How you’ll talk to patients</h1>
              <p className="muted">Patients reach you by {list(me.channels.map((c) => (c === 'WHATSAPP' ? CHANNEL[c] : CHANNEL[c].toLowerCase())))}. They never see your number until they have paid.</p>
            </div>
            <CallFields me={me} f={f} set={set} />
          </section>
        ) : null}

        {step === 2 ? (
          <section className="stack turn" key="2" data-turn={turn}>
            <div>
              <h1 className="ob-title" ref={title} tabIndex={-1}>When can you consult?</h1>
              <p className="muted">Pick a starting pattern. You can fine-tune every day later under Hours.</p>
            </div>
            <Week windows={week} />
            {me.availability.length ? (
              <button type="button" aria-pressed={!preset} className={`ob-option${!preset ? ' on' : ''}`} onClick={() => setPreset(null)}>
                <strong>Keep my current hours</strong>
                <span className="muted small">{hoursLine(me.availability)}</span>
              </button>
            ) : null}
            <div className="ob-options">
              {HOURS.map((h) => (
                <button key={h.id} type="button" aria-pressed={preset === h.id} className={`ob-option${preset === h.id ? ' on' : ''}`} onClick={() => { setPreset(h.id); haptic('light'); }}>
                  <strong>{h.name}</strong>
                  <span className="muted small">{h.sub}</span>
                </button>
              ))}
            </div>
            {preset ? (
              <div className="field tab-in">
                <span>Each consultation lasts</span>
                <Segmented value={slot} onChange={setSlot} label="Consultation length" options={[{ value: '15', label: '15 min' }, { value: '20', label: '20 min' }, { value: '30', label: '30 min' }]} />
                <span className="muted small">
                  {(() => {
                    const p = HOURS.find((h) => h.id === preset)!;
                    const perDay = p.windows.reduce((n, [s, e]) => n + Math.floor(((e - s) * 60) / Number(slot)), 0);
                    return `Room for up to ${plural(perDay, 'patient')} a day.`;
                  })()}
                </span>
              </div>
            ) : null}
          </section>
        ) : null}

        {step === 3 ? (
          <section className="stack turn" key="3" data-turn={turn}>
            <div>
              <h1 className="ob-title" ref={title} tabIndex={-1}>This is how patients see you</h1>
              <p className="muted">Check it over. When you go live you appear in the BarakaBari app and patients can book your open times.</p>
            </div>
            <Segmented value={view} onChange={setView} label="Preview" options={[{ value: 'card', label: 'In the list' }, { value: 'profile', label: 'Full profile' }]} />
            <div className="ob-preview tab-in" key={view}>
              {view === 'card' ? (
                <DoctorCard d={preview} footer={<><span className="grow muted small">Next free time shows here</span><span className="btn primary small" aria-hidden="true">Book</span></>} />
              ) : (
                <DoctorProfileView d={preview} />
              )}
            </div>
            <ul className="ob-check">
              <li className="done">Profile and qualifications</li>
              <li className="done">{list(me.channels.map((c) => CHANNEL[c]))} ready</li>
              <li className={me.availability.length ? 'done' : undefined}>{me.availability.length ? `Hours set, ${hoursLine(me.availability)}` : 'Consulting hours missing'}</li>
            </ul>
          </section>
        ) : null}

        <footer className="ob-foot">
          {step > 0 ? <button type="button" className="btn ghost" disabled={busy} onClick={() => setStep(step - 1)}>Back</button> : <span />}
          <span className="grow" />
          {blocker ? <span className="muted small ob-hint">{blocker}</span> : null}
          <button type="button" className="btn primary" disabled={busy || !!blocker} onClick={() => void next()}>
            {busy ? 'Saving…' : step === 3 ? 'Go live' : 'Continue'}
          </button>
        </footer>
      </div>
    </main>
  );
}
