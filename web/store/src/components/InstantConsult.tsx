'use client';

import {
  CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, formatTk, RED_FLAGS, routeArea, SEVERITY_LABEL, type Triage,
} from '@albarakah/domain';
import { AREA_HUE, AreaIcon, CameraShot, confirmAction, haptic, Icon, invalidate, move, plural, uploadVisitPhoto, useRouter } from '@albarakah/ui';
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { api, useApi, useGet } from '@/lib/api';

interface Status { available: boolean; doctorsOnDuty: number; matching: number; feePoisha: number; responseMinutes: number }
interface Health { dateOfBirth?: string; sex?: '' | Triage['sex'] }

type Draft = {
  forWhom: Triage['forWhom']; name: string; age: string; sex: Triage['sex'] | null; photo: Blob | null;
  area: CareAreaKey | null; symptoms: string[]; duration: Triage['duration'] | null; severity: Triage['severity'] | null; redFlags: string[]; note: string;
};
const BLANK: Draft = { forWhom: 'SELF', name: '', age: '', sex: null, photo: null, area: null, symptoms: [], duration: null, severity: null, redFlags: [], note: '' };
const STEPS = ['who', 'photo', 'what', 'since', 'bad', 'pay'] as const;
const SEVERITY_HINT: Record<Triage['severity'], string> = { MILD: 'I can go about my day', MODERATE: 'It gets in the way', SEVERE: 'It is hard to do anything' };
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
/** Draws a change of screen as a slide, see `flow` in store.css. */
const glideTo = (kind: 'flow-open' | 'flow-close' | 'flow-next' | 'flow-back' | 'flow-pick', update: () => void) => move(kind, () => flushSync(update));
const yearsSince = (dob: string) => {
  const y = Math.floor((Date.now() - new Date(dob).getTime()) / 31_557_600_000);
  return y >= 0 && y <= 120 ? String(y) : '';
};

/**
 * "Talk to a doctor now": a picture and three quick questions, one per screen, then the request goes to every
 * suitable doctor who is live and the first to pick it up calls the patient in the app.
 */
export function InstantConsult({ autoStart = false, area = null }: { autoStart?: boolean; area?: CareAreaKey | null }) {
  const router = useRouter();
  const { user, ready } = useApi();
  const [open, setOpen] = useState(false);
  const { data: s } = useGet<Status>('/consultations/instant/status', { staleMs: 20_000, pollMs: 30_000 });

  const show = useCallback((on: boolean) => glideTo(on ? 'flow-open' : 'flow-close', () => setOpen(on)), []);

  // "Talk now" from the home page lands here with ?now=1: open the questions straight away, once.
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoStart || autoDone.current || !ready || !s?.available) return;
    autoDone.current = true;
    if (user) show(true);
    else router.push(`/login?next=${encodeURIComponent('/doctors?now=1')}`);
  }, [autoStart, ready, s?.available, user, router, show]);

  if (!s) return null;
  return (
    <>
      <section className={`instant-card${s.available ? ' on' : ''}`}>
        <span className="instant-glow" aria-hidden="true" />
        <div>
          {s.available ? <span className="instant-badge"><span className="instant-pulse" aria-hidden="true" /> {plural(s.doctorsOnDuty, 'doctor')} online</span> : null}
          <h2>{s.available ? 'Talk to a doctor now' : 'No doctor is online this minute'}</h2>
          <p>{s.available ? `Answer three quick questions and a doctor calls you here within about ${s.responseMinutes} minutes. Your prescription follows.` : 'Pick a doctor and a time below, and they will call you then.'}</p>
        </div>
        {s.available ? <button className="btn primary" type="button" onClick={() => (user ? show(true) : router.push(`/login?next=${encodeURIComponent('/doctors?now=1')}`))}>
          Start now <span className="instant-fee">{formatTk(s.feePoisha)}</span>
        </button> : null}
      </section>
      {open ? createPortal(<Flow presetArea={area} onClose={() => show(false)} />, document.body) : null}
    </>
  );
}

/** The whole-screen questions. On a phone it is the screen; on a wider one, a card in the middle of it. */
function Flow({ presetArea, onClose }: { presetArea: CareAreaKey | null; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>({ ...BLANK, area: presetArea });
  const [tried, setTried] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const self = d.forWhom === 'SELF';

  // Already told us once, in the health profile: don't ask again. It may arrive late, so an age already typed or cleared stays.
  const ageTouched = useRef(false);
  const { data: health } = useGet<Health>('/me/health', { staleMs: 300_000 });
  useEffect(() => {
    if (!health || !self) return;
    setD((x) => ({ ...x, age: x.age || (health.dateOfBirth && !ageTouched.current ? yearsSince(health.dateOfBirth) : ''), sex: x.sex ?? (health.sex || null) }));
  }, [health, self]);

  const age = Number(d.age);
  const routed = d.area && d.age !== '' ? routeArea({ age, area: d.area }) : d.area;
  const { data: s } = useGet<Status>(`/consultations/instant/status${routed ? `?area=${routed}` : ''}`, { staleMs: 20_000, pollMs: 30_000 });
  const ok = [
    d.age !== '' && age <= 120 && !!d.sex && (self || d.name.trim().length >= 2),
    true,
    !!d.area && (d.symptoms.length > 0 || d.note.trim().length >= 3),
    !!d.duration,
    !!d.severity && (!d.redFlags.length || ack),
    !!s?.available,
  ][step];

  useEffect(() => {
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => void (document.body.style.overflow = was);
  }, []);

  // A screen reader starts at each new question, and Escape asks to leave.
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => heading.current?.querySelector('h1')?.focus({ preventScroll: true }), [step]);
  const leave = useRef(stop);
  leave.current = stop;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) void leave.current(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  // The problem last tapped: its card travels between its place in the list and the top.
  const [near, setNear] = useState<string>();
  const go = (n: number) => {
    const kind = n > step ? 'flow-next' : 'flow-back';
    glideTo(kind, () => { setTried(false); setError(''); setStep(n); });
  };
  async function stop() {
    if (busy) return;
    if (step === 0 || (await confirmAction({ title: 'Stop here?', message: 'Your answers will be cleared.', confirm: 'Stop', destructive: true }))) onClose();
  }
  function next() {
    if (!ok) return setTried(true);
    haptic('light');
    if (step < STEPS.length - 1) go(step + 1);
    else void send();
  }
  function back() {
    if (step) go(step - 1);
    else onClose();
  }

  async function send() {
    if (!d.area || !d.duration || !d.severity || !d.sex) return;
    setBusy(true);
    setError('');
    try {
      const photoKey = d.photo ? await uploadVisitPhoto(api, d.photo) : undefined;
      const note = d.note.trim();
      const c = await api.post<{ id: string; status: string }>('/consultations/instant', {
        reason: (note.length >= 3 ? note : [careArea(d.area).label, d.symptoms.join(', ')].filter(Boolean).join(': ')).slice(0, 500),
        triage: { forWhom: d.forWhom, age, sex: d.sex, area: d.area, symptoms: d.symptoms, duration: d.duration, severity: d.severity, redFlags: d.redFlags } satisfies Triage,
        ...(self ? {} : { patientName: d.name.trim() }),
        ...(photoKey ? { photoKey } : {}),
      });
      invalidate('/consultations');
      // One already paid for is reopened, never charged twice.
      if (c.status !== 'HOLD') return router.push(`/doctors/bookings/${c.id}`);
      const { redirectUrl } = await api.post<{ redirectUrl: string }>('/payments/start', { purpose: 'CONSULTATION', refId: c.id });
      location.href = redirectUrl;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const fee = s ? formatTk(s.feePoisha) : '';
  const area = routed ? careArea(routed) : null;
  const you = self ? 'you' : 'them';
  const missing = !tried || ok ? '' : [
    !self && d.name.trim().length < 2 ? 'Write their full name.' : 'Fill in the age and sex, so the doctor can choose safe medicine.',
    '',
    d.area ? 'Tap at least one, or write it.' : 'Choose the closest one.',
    'Choose one.',
    d.severity ? 'Read the warning, then tick the box.' : 'Choose how bad it is.',
    '',
  ][step];
  return (
    <div className="flow" role="dialog" aria-modal="true" aria-label="Talk to a doctor">
      <form className="flow-card" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
        <header className="flow-bar">
          <button type="button" className="flow-round" aria-label="Back" disabled={busy} onClick={back}><Icon name="back" size={18} /></button>
          <span className="flow-progress" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></span>
          <button type="button" className="flow-round" aria-label="Close" disabled={busy} onClick={() => void stop()}><Icon name="close" size={18} /></button>
        </header>

        <div className="flow-body" key={step} ref={heading}>
          {step === 0 ? (
            <>
              <h1 tabIndex={-1}>Who needs the doctor?</h1>
              <div className="flow-row" role="radiogroup" aria-label="Who needs the doctor?">
                {(['SELF', 'OTHER'] as const).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={d.forWhom === v} onClick={() => { if (d.forWhom === v) return; ageTouched.current = false; setD((x) => ({ ...x, forWhom: v, age: '', sex: null, photo: null })); }}>{v === 'SELF' ? 'Me' : 'Someone else'}</button>
                ))}
              </div>
              {self ? null : <label className="field">Their full name<input className="input" value={d.name} maxLength={80} autoComplete="off" onChange={(e) => set('name', e.target.value)} /></label>}
              <label className="field">{self ? 'Your age' : 'Their age'}
                <input className="input" inputMode="numeric" value={d.age} placeholder="Years" onChange={(e) => { ageTouched.current = true; set('age', e.target.value.replace(/\D/g, '').slice(0, 3)); }} />
              </label>
              <div className="field">Sex
                <div className="flow-row" role="radiogroup" aria-label="Sex">
                  {(['MALE', 'FEMALE', 'OTHER'] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={d.sex === v} onClick={() => set('sex', v)}>{v === 'MALE' ? 'Male' : v === 'FEMALE' ? 'Female' : 'Other'}</button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <h1 tabIndex={-1}>{d.photo ? 'Happy with this picture?' : 'Take a quick picture'}</h1>
              <p className="muted">{d.photo ? 'Only your doctor sees it.' : `It helps the doctor know ${you} before the call. Only the doctor gets it.`}</p>
              <CameraShot value={d.photo} onShot={(b) => set('photo', b)} />
            </>
          ) : null}

          {step === 2 ? (
            <>
              <p className="flow-q">Question 1 of 3</p>
              <h1 tabIndex={-1}>What is bothering {you}?</h1>
              <div className="flow-choices" role="radiogroup" aria-label="Main problem">
                {CARE_AREAS.filter((a) => !d.area || a.key === d.area).map((a) => (
                  <button key={a.key} type="button" role="radio" aria-checked={d.area === a.key} className="flow-area" style={{ '--hue': AREA_HUE[a.key], viewTransitionName: near === a.key ? 'area' : undefined } as CSSProperties}
                    onClick={() => { haptic('light'); flushSync(() => setNear(a.key)); glideTo('flow-pick', () => { setTried(false); setD((x) => ({ ...x, area: x.area === a.key ? null : a.key, symptoms: [] })); }); }}>
                    <span className="area-glyph"><AreaIcon area={a.key} /></span>
                    <strong>{a.label}</strong><small>{d.area === a.key ? 'Tap to change' : a.hint}</small>
                  </button>
                ))}
              </div>
              {d.area ? (
                <>
                  <h2>Tap everything that fits</h2>
                  <div className="triage-pills">
                    {careArea(d.area).symptoms.map((x) => (
                      <button key={x} type="button" aria-pressed={d.symptoms.includes(x)} className={d.symptoms.includes(x) ? 'on' : undefined} onClick={() => set('symptoms', toggle(d.symptoms, x))}>{x}</button>
                    ))}
                  </div>
                  <label className="field"><span>Something else? <small className="muted">(optional)</small></span>
                    <textarea className="input" rows={2} maxLength={500} value={d.note} placeholder="e.g. took paracetamol last night" onChange={(e) => set('note', e.target.value)} />
                  </label>
                </>
              ) : null}
            </>
          ) : null}

          {step === 3 ? (
            <>
              <p className="flow-q">Question 2 of 3</p>
              <h1 tabIndex={-1}>How long has it been?</h1>
              <div className="flow-choices one" role="radiogroup" aria-label="How long">
                {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={d.duration === k} onClick={() => { set('duration', k); haptic('light'); go(4); }}><strong>{DURATION_LABEL[k]}</strong></button>
                ))}
              </div>
            </>
          ) : null}

          {step === 4 ? (
            <>
              <p className="flow-q">Question 3 of 3</p>
              <h1 tabIndex={-1}>How bad is it now?</h1>
              <div className="flow-choices one" role="radiogroup" aria-label="How bad">
                {(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={d.severity === k} onClick={() => set('severity', k)}><strong>{SEVERITY_LABEL[k]}</strong>{self ? <small>{SEVERITY_HINT[k]}</small> : null}</button>
                ))}
              </div>
              <h2>Is any of this happening right now?</h2>
              <div className="triage-pills danger">
                {RED_FLAGS.map((f) => (
                  <button key={f} type="button" aria-pressed={d.redFlags.includes(f)} className={d.redFlags.includes(f) ? 'on' : undefined} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAck(false); }}>{f}</button>
                ))}
              </div>
            </>
          ) : null}

          {step === 5 && d.area ? (
            <>
              <h1 tabIndex={-1}>Ready to find your doctor</h1>
              <dl className="flow-sum">
                <div><dt>Patient</dt><dd>{self ? 'Me' : d.name.trim()}, {age} years, {d.sex?.toLowerCase()}</dd></div>
                <div><dt>Problem</dt><dd>{[...d.symptoms, d.note.trim()].filter(Boolean).join(', ') || careArea(d.area).label}</dd></div>
                <div><dt>How long</dt><dd>{d.duration ? DURATION_LABEL[d.duration] : ''}{d.severity ? `, ${SEVERITY_LABEL[d.severity].toLowerCase()}` : ''}</dd></div>
                <div><dt>Doctor</dt><dd>{area?.specialty}</dd></div>
                <div className="total"><dt>Fee</dt><dd>{fee}</dd></div>
              </dl>
              {routed !== d.area ? <p className="muted small">Patients under 13 are sent to a child doctor first.</p> : null}
              <p className="muted">
                {!s ? '' : !s.available ? 'No doctor is online right now. Please try again soon or book a time.' : s.matching > 0
                  ? `${plural(s.matching, 'suitable doctor')} ${s.matching === 1 ? 'is' : 'are'} online and will be alerted.`
                  : `No ${area?.specialty.toLowerCase()} is online, so ${plural(s.doctorsOnDuty, 'other doctor')} will be alerted.`}
                {s?.available ? ' If nobody can take the call, you are refunded automatically.' : ''}
              </p>
            </>
          ) : null}
        </div>

        <footer className="flow-foot">
          {/* Said here and not among the answers, so it is on screen however far the list is scrolled. */}
          {step === 4 && d.redFlags.length ? (
            <div className="triage-alarm" role="alert">
              <strong>This may be an emergency.</strong>
              <span>Call <a href="tel:999">999</a> or go to the nearest hospital now. An online call cannot examine or treat this.</span>
              <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span className="small">I understand. I still want a doctor’s advice while I arrange help.</span>
              </label>
            </div>
          ) : null}
          {error ? <p className="notice bad" role="alert">{error}</p> : null}
          {missing ? <p className="error" role="alert">{missing}</p> : null}
          <button type="submit" className="btn primary block" disabled={busy || (step === 5 && !ok)}>
            {busy ? 'One moment…' : step === 1 ? (d.photo ? 'Use this picture' : 'Skip the picture') : step === 5 ? `Pay ${fee} with bKash` : 'Next'}
          </button>
        </footer>
      </form>
    </div>
  );
}
