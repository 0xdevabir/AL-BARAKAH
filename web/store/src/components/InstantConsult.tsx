'use client';

import {
  CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, formatTk, RED_FLAGS, routeArea, SEVERITY_LABEL, type Triage,
} from '@albarakah/domain';
import { invalidate, Segmented, Sheet } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useApi, useGet } from '@/lib/api';

interface Status { available: boolean; doctorsOnDuty: number; matching: number; feePoisha: number; responseMinutes: number }
export interface Kiosk { id: string; name: string; code: string; isActive: boolean }

type Draft = Omit<Triage, 'age' | 'area'> & { age: string; area: CareAreaKey | null; note: string; patientName: string; memberId: string };

const STEPS = ['Patient', 'Problem', 'Symptoms', 'Urgency', 'Confirm'] as const;
const blank = (kiosk: boolean): Draft => ({
  forWhom: kiosk ? 'OTHER' : 'SELF', age: '', sex: 'MALE', area: null, symptoms: [], duration: 'TODAY',
  severity: 'MILD', redFlags: [], note: '', patientName: '', memberId: '',
});
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/**
 * "See a doctor now". A few quick questions decide which kind of doctor should see the patient; every
 * suitable doctor who is live gets the request and the first to pick it up starts the call. At a partner's
 * kiosk (a university medical centre) there is no payment: the centre is billed monthly.
 */
export function InstantConsult({ kiosk, autoStart = false, area: presetArea = null }: { kiosk?: Kiosk | null; autoStart?: boolean; area?: CareAreaKey | null }) {
  const router = useRouter();
  const { user, ready } = useApi();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>(() => blank(!!kiosk));
  const [ackFlags, setAckFlags] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const age = Number(d.age);
  const routed = d.area && d.age !== '' ? routeArea({ age, area: d.area }) : d.area;
  const { data: s } = useGet<Status>(`/consultations/instant/status${open && routed ? `?area=${routed}` : ''}`, { staleMs: 20_000, pollMs: 30_000 });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // "Talk now" from the home page lands here with ?now=1: open the questions straight away, once.
  const autoDone = useRef(false);
  useEffect(() => {
    if (!autoStart || autoDone.current || !ready || !s?.available) return;
    autoDone.current = true;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent('/doctors?now=1')}`);
      return;
    }
    if (presetArea) setD((x) => ({ ...x, area: presetArea }));
    setOpen(true);
  }, [autoStart, ready, s?.available, user, presetArea, router]);

  const valid = [
    d.age !== '' && Number.isInteger(age) && age >= 0 && age <= 120 && (!kiosk || d.patientName.trim().length >= 2),
    !!d.area,
    d.symptoms.length > 0 || d.note.trim().length >= 3,
    !d.redFlags.length || ackFlags,
    true,
  ];

  function reset() {
    setStep(0);
    setD(blank(!!kiosk));
    setAckFlags(false);
    setError('');
  }

  async function start() {
    if (!d.area) return;
    setBusy(true);
    setError('');
    const triage: Triage = { forWhom: d.forWhom, age, sex: d.sex, area: d.area, symptoms: d.symptoms, duration: d.duration, severity: d.severity, redFlags: d.redFlags };
    const reason = d.note.trim() || [careArea(d.area).label, ...d.symptoms].join(': ').slice(0, 500);
    try {
      const c = await api.post<{ id: string; status: string }>('/consultations/instant', {
        reason, triage,
        ...(kiosk ? { patientName: d.patientName.trim(), memberId: d.memberId.trim() || undefined } : {}),
      });
      invalidate('/consultations');
      invalidate('/kiosk/sessions');
      // A kiosk request goes straight to the doctors; an instant consult already paid for is reopened, never charged twice.
      if (c.status !== 'HOLD') {
        setOpen(false);
        reset();
        setBusy(false);
        return router.push(`/doctors/bookings/${c.id}`);
      }
      const { redirectUrl } = await api.post<{ redirectUrl: string }>('/payments/start', { purpose: 'CONSULTATION', refId: c.id });
      location.href = redirectUrl;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!s) return null;
  const fee = kiosk ? null : formatTk(s.feePoisha);
  const area = d.area ? careArea(d.area) : null;
  const routedArea = routed ? careArea(routed) : null;

  return (
    <>
      <section className={`instant-card${s.available ? ' on' : ''}`}>
        <span className="instant-glow" aria-hidden="true" />
        <span className="instant-badge">
          {s.available ? <><span className="instant-pulse" aria-hidden="true" /> {s.doctorsOnDuty} doctor{s.doctorsOnDuty === 1 ? '' : 's'} online</> : 'Offline'}
        </span>
        <h2>{kiosk ? `${kiosk.name} · doctor desk` : 'Talk to a doctor now'}</h2>
        <p>
          Answer four quick questions and the right kind of doctor joins a video call within about {s.responseMinutes} minutes.
          {kiosk ? ' No payment at this desk.' : ' Prescription in the app.'}
        </p>
        <button
          className="btn primary"
          type="button"
          disabled={!s.available}
          onClick={() => (user ? setOpen(true) : router.push('/login?next=/doctors'))}
        >
          {!s.available ? 'No doctor online right now' : kiosk ? 'Start a new patient' : <>Start now <span className="instant-fee">{fee}</span></>}
        </button>
      </section>

      <Sheet open={open} onClose={() => !busy && setOpen(false)} title={kiosk ? 'New patient' : 'See a doctor now'}>
        <div className="stack triage">
          <ol className="triage-steps" aria-label="Steps">
            {STEPS.map((t, i) => (
              <li key={t} className={i === step ? 'on' : i < step ? 'done' : undefined} aria-current={i === step ? 'step' : undefined}>
                {i < step ? <button type="button" onClick={() => setStep(i)}>{t}</button> : t}
              </li>
            ))}
          </ol>

          {step === 0 ? (
            <div className="stack">
              {kiosk ? (
                <>
                  <label className="field">
                    <span>Student's full name</span>
                    <input className="input" value={d.patientName} onChange={(e) => set('patientName', e.target.value)} maxLength={80} autoComplete="off" autoFocus />
                  </label>
                  <label className="field">
                    <span>Student ID <span className="muted small">(optional)</span></span>
                    <input className="input" value={d.memberId} onChange={(e) => set('memberId', e.target.value)} maxLength={40} autoComplete="off" inputMode="text" />
                  </label>
                </>
              ) : (
                <div className="field">
                  <span>Who is the doctor seeing?</span>
                  <Segmented label="Who is the patient" value={d.forWhom} onChange={(v) => set('forWhom', v)} options={[{ value: 'SELF', label: 'Me' }, { value: 'OTHER', label: 'Someone else' }]} />
                </div>
              )}
              <label className="field">
                <span>{d.forWhom === 'SELF' ? 'Your age' : 'Patient age'} <span className="muted small">(years)</span></span>
                <input className="input" inputMode="numeric" pattern="[0-9]*" value={d.age} onChange={(e) => set('age', e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="e.g. 21" autoFocus={!kiosk} />
              </label>
              <div className="field">
                <span>Sex</span>
                <Segmented label="Sex" value={d.sex} onChange={(v) => set('sex', v)} options={[{ value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }, { value: 'OTHER', label: 'Other' }]} />
              </div>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="stack">
              <p className="muted small" style={{ margin: 0 }}>What is the problem mostly about? This decides which doctors are alerted first.</p>
              <div className="triage-areas" role="radiogroup" aria-label="Care area">
                {CARE_AREAS.map((a) => (
                  <button
                    key={a.key}
                    type="button"
                    role="radio"
                    aria-checked={d.area === a.key}
                    className={`triage-area${d.area === a.key ? ' on' : ''}`}
                    onClick={() => setD((x) => ({ ...x, area: a.key, symptoms: x.area === a.key ? x.symptoms : [] }))}
                  >
                    <strong>{a.label}</strong>
                    <span className="muted small">{a.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {step === 2 && area ? (
            <div className="stack">
              <div className="field">
                <span>What is bothering {d.forWhom === 'SELF' && !kiosk ? 'you' : 'the patient'}? <span className="muted small">Pick all that apply</span></span>
                <div className="triage-pills">
                  {area.symptoms.map((sym) => (
                    <button key={sym} type="button" aria-pressed={d.symptoms.includes(sym)} className={d.symptoms.includes(sym) ? 'on' : undefined} onClick={() => set('symptoms', toggle(d.symptoms, sym))}>
                      {sym}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <span>Since when?</span>
                <div className="triage-pills" role="radiogroup" aria-label="Since when">
                  {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={d.duration === k} className={d.duration === k ? 'on' : undefined} onClick={() => set('duration', k)}>
                      {DURATION_LABEL[k]}
                    </button>
                  ))}
                </div>
              </div>
              <label className="field">
                <span>Anything else the doctor should know? <span className="muted small">(optional)</span></span>
                <textarea className="input" value={d.note} onChange={(e) => set('note', e.target.value)} maxLength={500} rows={3} placeholder="e.g. fever 101°F since last night, took paracetamol" />
              </label>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="stack">
              <div className="field">
                <span>How bad is it?</span>
                <Segmented label="Severity" value={d.severity} onChange={(v) => set('severity', v)} options={(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k) => ({ value: k, label: SEVERITY_LABEL[k] }))} />
              </div>
              <div className="field">
                <span>Any of these right now?</span>
                <div className="triage-pills danger">
                  {RED_FLAGS.map((f) => (
                    <button key={f} type="button" aria-pressed={d.redFlags.includes(f)} className={d.redFlags.includes(f) ? 'on' : undefined} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAckFlags(false); }}>
                      {f}
                    </button>
                  ))}
                </div>
              </div>
              {d.redFlags.length ? (
                <div className="triage-alarm" role="alert">
                  <strong>This may be an emergency.</strong>
                  <span>Call <a href="tel:999">999</a> or go to the nearest hospital emergency now. A video call cannot examine or treat this.</span>
                  <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                    <input type="checkbox" checked={ackFlags} onChange={(e) => setAckFlags(e.target.checked)} />
                    <span className="small">I understand. I still want a doctor's advice by video while I arrange help.</span>
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 4 && area ? (
            <div className="stack">
              <div className="group">
                {kiosk ? <div className="row between"><span className="muted">Student</span><span>{d.patientName.trim()}{d.memberId.trim() ? ` · ${d.memberId.trim()}` : ''}</span></div> : null}
                <div className="row between"><span className="muted">Patient</span><span>{d.forWhom === 'SELF' && !kiosk ? 'Me' : 'Someone else'}, {age} y, {d.sex.toLowerCase()}</span></div>
                <div className="row between"><span className="muted">Doctor</span><span>{routedArea?.specialty ?? area.specialty}</span></div>
                <div className="row between" style={{ gap: 16 }}><span className="muted">Problem</span><span style={{ textAlign: 'right' }}>{[...d.symptoms, d.note.trim()].filter(Boolean).join(', ') || area.label}</span></div>
                <div className="row between"><span className="muted">For</span><span>{DURATION_LABEL[d.duration]} · {SEVERITY_LABEL[d.severity]}</span></div>
                {fee ? <div className="row between"><span className="muted">Fee</span><span className="price">{fee}</span></div> : null}
              </div>
              {routed && routed !== d.area ? <p className="muted small" style={{ margin: 0 }}>Patients under 13 are sent to a child doctor first.</p> : null}
              <p className="muted small" style={{ margin: 0 }}>
                {s.matching > 0
                  ? `${s.matching} ${routedArea?.label.toLowerCase() ?? ''} doctor${s.matching === 1 ? ' is' : 's are'} online and will be alerted.`
                  : `No ${routedArea?.label.toLowerCase() ?? ''} specialist is online, so ${s.doctorsOnDuty} general doctor${s.doctorsOnDuty === 1 ? '' : 's'} will be alerted.`}
                {' '}The first to pick up joins within about {s.responseMinutes} minutes.
                {kiosk ? '' : ' If nobody can take the call, you are refunded automatically.'}
              </p>
            </div>
          ) : null}

          {error ? <p className="error" role="alert">{error}</p> : null}

          <div className="row" style={{ gap: 8 }}>
            {step > 0 ? <button className="btn" type="button" disabled={busy} onClick={() => setStep(step - 1)}>Back</button> : null}
            {step < STEPS.length - 1 ? (
              <button className="btn primary grow" type="button" disabled={!valid[step]} onClick={() => setStep(step + 1)}>Next</button>
            ) : (
              <button className="btn primary grow" type="button" disabled={busy || !s.available} onClick={() => void start()}>
                {busy ? 'Sending…' : kiosk ? 'Send to doctors' : `Pay ${fee} with bKash`}
              </button>
            )}
          </div>
        </div>
      </Sheet>
    </>
  );
}
