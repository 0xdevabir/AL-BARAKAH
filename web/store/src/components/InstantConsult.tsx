'use client';

import { AREA_HUE, AreaIcon, Bi, bnNum, CameraShot, confirmAction, formatTk, haptic, Icon, invalidate, LangButton, move, plural, say, T, uploadVisitPhoto, useLang, useRouter } from '@albarakah/ui';
import { CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, RED_FLAGS, routeArea, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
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
  useLang();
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
          {s.available ? <span className="instant-badge"><span className="instant-pulse" aria-hidden="true" /> <Bi line bn={`${bnNum(s.doctorsOnDuty)} জন ডাক্তার অনলাইনে`} en={`${plural(s.doctorsOnDuty, 'doctor')} online`} /></span> : null}
          <h2>{s.available ? <T>Talk to a doctor now</T> : <T>No doctor is online this minute</T>}</h2>
          <p>{s.available ? <Bi bn={`তিনটা ছোট প্রশ্নের উত্তর দিন, প্রায় ${bnNum(s.responseMinutes)} মিনিটে ডাক্তার কল দেবেন। তারপর প্রেসক্রিপশন।`} en={`Answer three quick questions and a doctor calls you here within about ${s.responseMinutes} minutes. Your prescription follows.`} /> : <T>Pick a doctor and a time below, and they will call you then.</T>}</p>
        </div>
        {s.available ? <button className="btn primary" type="button" onClick={() => (user ? show(true) : router.push(`/login?next=${encodeURIComponent('/doctors?now=1')}`))}>
          <T>Start now</T> <span className="instant-fee">{formatTk(s.feePoisha)}</span>
        </button> : null}
      </section>
      {open ? createPortal(<Flow presetArea={area} onClose={() => show(false)} />, document.body) : null}
    </>
  );
}

/** The whole-screen questions. On a phone it is the screen; on a wider one, a card in the middle of it. */
function Flow({ presetArea, onClose }: { presetArea: CareAreaKey | null; onClose: () => void }) {
  useLang();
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
    if (step === 0 || (await confirmAction({ title: 'Stop and start over?', message: 'What was filled in here will be cleared.', confirm: 'Clear and leave', destructive: true }))) onClose();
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
    !self && d.name.trim().length < 2 ? say('Write their full name.') : say('Fill in the age and sex, so the doctor can choose safe medicine.'),
    '',
    d.area ? say('Tap at least one, or write it.') : say('Choose the closest one.'),
    say('Choose one.'),
    d.severity ? say('Read the warning, then tick the box.') : say('Choose how bad it is.'),
    '',
  ][step];
  return (
    <div className="flow" role="dialog" aria-modal="true" aria-label={say('Talk to a doctor')}>
      <form className="flow-card" onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
        <header className="flow-bar">
          <button type="button" className="flow-round" aria-label={say('Back')} disabled={busy} onClick={back}><Icon name="back" size={18} /></button>
          <span className="flow-progress" role="progressbar" aria-label={say('Progress')} aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1}><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></span>
          <LangButton />
          <button type="button" className="flow-round" aria-label={say('Close')} disabled={busy} onClick={() => void stop()}><Icon name="close" size={18} /></button>
        </header>

        <div className="flow-body" key={step} ref={heading}>
          {step === 0 ? (
            <>
              <h1 tabIndex={-1}><T>Who needs the doctor?</T></h1>
              <div className="flow-row" role="radiogroup" aria-label={say('Who needs the doctor?')}>
                {(['SELF', 'OTHER'] as const).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={d.forWhom === v} onClick={() => { if (d.forWhom === v) return; ageTouched.current = false; setD((x) => ({ ...x, forWhom: v, age: '', sex: null, photo: null })); }}>{v === 'SELF' ? <T>Me</T> : <T>Someone else</T>}</button>
                ))}
              </div>
              {self ? null : <label className="field"><T>Their full name</T><input className="input" value={d.name} maxLength={80} autoComplete="off" onChange={(e) => set('name', e.target.value)} /></label>}
              <label className="field">{self ? <T>Your age</T> : <T>Their age</T>}
                <input className="input" inputMode="numeric" value={d.age} placeholder={say('Years')} onChange={(e) => { ageTouched.current = true; set('age', e.target.value.replace(/\D/g, '').slice(0, 3)); }} />
              </label>
              <div className="field"><T>Sex</T>
                <div className="flow-row" role="radiogroup" aria-label={say('Sex')}>
                  {(['MALE', 'FEMALE', 'OTHER'] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={d.sex === v} onClick={() => set('sex', v)}>{v === 'MALE' ? <T>Male</T> : v === 'FEMALE' ? <T>Female</T> : <T>Other</T>}</button>
                  ))}
                </div>
              </div>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <h1 tabIndex={-1}>{d.photo ? <T>Happy with this picture?</T> : <T>Take a quick picture</T>}</h1>
              <p className="muted">{d.photo ? <T>Only your doctor sees it.</T> : <Bi bn="কলের আগে ডাক্তার রোগীকে চিনতে পারবেন। ছবি শুধু ডাক্তারই পাবেন।" en={`It helps the doctor know ${you} before the call. Only the doctor gets it.`} />}</p>
              <CameraShot value={d.photo} onShot={(b) => set('photo', b)} />
            </>
          ) : null}

          {step === 2 ? (
            <>
              <p className="flow-q"><T>Question 1 of 3</T></p>
              <h1 tabIndex={-1}><T>{`What is bothering ${you}?`}</T></h1>
              <div className="flow-choices" role="radiogroup" aria-label={say('Main problem')}>
                {CARE_AREAS.filter((a) => !d.area || a.key === d.area).map((a) => (
                  <button key={a.key} type="button" role="radio" aria-checked={d.area === a.key} className="flow-area" style={{ '--hue': AREA_HUE[a.key], viewTransitionName: near === a.key ? 'area' : undefined } as CSSProperties}
                    onClick={() => { haptic('light'); flushSync(() => setNear(a.key)); glideTo('flow-pick', () => { setTried(false); setD((x) => ({ ...x, area: x.area === a.key ? null : a.key, symptoms: [] })); }); }}>
                    <span className="area-glyph"><AreaIcon area={a.key} /></span>
                    <strong><T>{a.label}</T></strong><small>{d.area === a.key ? <T>Tap to change</T> : <T>{a.hint}</T>}</small>
                  </button>
                ))}
              </div>
              {d.area ? (
                <>
                  <h2><T>Tap everything that fits</T></h2>
                  <div className="triage-pills">
                    {careArea(d.area).symptoms.map((x) => (
                      <button key={x} type="button" aria-pressed={d.symptoms.includes(x)} className={d.symptoms.includes(x) ? 'on' : undefined} onClick={() => set('symptoms', toggle(d.symptoms, x))}><T>{x}</T></button>
                    ))}
                  </div>
                  <label className="field"><span><T>Something else?</T> <small className="muted"><T>(optional)</T></small></span>
                    <textarea className="input" rows={2} maxLength={500} value={d.note} placeholder={say('e.g. took paracetamol last night')} onChange={(e) => set('note', e.target.value)} />
                  </label>
                </>
              ) : null}
            </>
          ) : null}

          {step === 3 ? (
            <>
              <p className="flow-q"><T>Question 2 of 3</T></p>
              <h1 tabIndex={-1}><T>How long has it been?</T></h1>
              <div className="flow-choices one" role="radiogroup" aria-label={say('How long')}>
                {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={d.duration === k} onClick={() => { set('duration', k); haptic('light'); go(4); }}><strong><T>{DURATION_LABEL[k]}</T></strong></button>
                ))}
              </div>
            </>
          ) : null}

          {step === 4 ? (
            <>
              <p className="flow-q"><T>Question 3 of 3</T></p>
              <h1 tabIndex={-1}><T>How bad is it now?</T></h1>
              <div className="flow-choices one" role="radiogroup" aria-label={say('How bad')}>
                {(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={d.severity === k} onClick={() => set('severity', k)}><strong><T>{SEVERITY_LABEL[k]}</T></strong>{self ? <small><T>{SEVERITY_HINT[k]}</T></small> : null}</button>
                ))}
              </div>
              <h2><T>Is any of this happening right now?</T></h2>
              <div className="triage-pills danger">
                {RED_FLAGS.map((f) => (
                  <button key={f} type="button" aria-pressed={d.redFlags.includes(f)} className={d.redFlags.includes(f) ? 'on' : undefined} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAck(false); }}><T>{f}</T></button>
                ))}
              </div>
            </>
          ) : null}

          {step === 5 && d.area ? (
            <>
              <h1 tabIndex={-1}><T>Ready to find your doctor</T></h1>
              <dl className="flow-sum">
                <div><dt><T>Patient</T></dt><dd>{say`${self ? 'Myself' : d.name.trim()}, ${age} years, ${(d.sex ?? '').toLowerCase()}`}</dd></div>
                <div><dt><T>Problem</T></dt><dd>{[...d.symptoms, d.note.trim()].filter(Boolean).map((x) => say(x)).join(', ') || say(careArea(d.area).label)}</dd></div>
                <div><dt><T>How long</T></dt><dd>{[d.duration ? DURATION_LABEL[d.duration] : '', d.severity ? SEVERITY_LABEL[d.severity] : ''].filter(Boolean).map((x) => say(x)).join(', ')}</dd></div>
                <div><dt><T>Doctor</T></dt><dd>{say(area?.specialty ?? '')}</dd></div>
                <div className="total"><dt><T>Fee</T></dt><dd>{fee}</dd></div>
              </dl>
              {routed !== d.area ? <p className="muted small"><T>Patients under 13 are sent to a child doctor first.</T></p> : null}
              <p className="muted">
                {!s ? null : !s.available ? <T>No doctor is online right now. Please try again soon or book a time.</T> : s.matching > 0
                  ? <Bi bn={`${bnNum(s.matching)} জন ডাক্তার অনলাইনে আছেন, তাঁদের কল যাবে। কেউ না ধরলে টাকা নিজে থেকেই ফেরত।`} en={`${plural(s.matching, 'suitable doctor')} ${s.matching === 1 ? 'is' : 'are'} online and will be alerted. If nobody can take the call, you are refunded automatically.`} />
                  : <Bi bn={`এই বিষয়ের ডাক্তার এখন নেই, তাই অন্য ${bnNum(s.doctorsOnDuty)} জনের কাছে কল যাবে। কেউ না ধরলে টাকা নিজে থেকেই ফেরত।`} en={`No ${area?.specialty.toLowerCase()} is online, so ${plural(s.doctorsOnDuty, 'other doctor')} will be alerted. If nobody can take the call, you are refunded automatically.`} />}
              </p>
            </>
          ) : null}
        </div>

        <footer className="flow-foot">
          {/* Said here and not among the answers, so it is on screen however far the list is scrolled. */}
          {step === 4 && d.redFlags.length ? (
            <div className="triage-alarm" role="alert">
              <strong><T>This may be an emergency.</T></strong>
              <span><Bi
                bn={<><a href="tel:999">৯৯৯</a> নম্বরে কল দিন বা এখনই কাছের হাসপাতালে যান। অনলাইন কলে এর চিকিৎসা হয় না।</>}
                en={<>Call <a href="tel:999">999</a> or go to the nearest hospital now. An online call cannot examine or treat this.</>}
              /></span>
              <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span className="small"><T>I understand. I still want a doctor’s advice while I arrange help.</T></span>
              </label>
            </div>
          ) : null}
          {error ? <p className="notice bad" role="alert">{say(error)}</p> : null}
          {missing ? <p className="error" role="alert"><T>{missing}</T></p> : null}
          <button type="submit" className="btn primary block" disabled={busy || (step === 5 && !ok)}>
            {busy ? <T>One moment…</T> : step === 1 ? (d.photo ? <T>Use this picture</T> : <T>Skip the picture</T>) : step === 5 ? <Bi bn={`বিকাশে ${fee} দিন`} en={`Pay ${fee} with bKash`} /> : <T>Next</T>}
          </button>
        </footer>
      </form>
    </div>
  );
}
