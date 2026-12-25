'use client';

import { CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, RED_FLAGS, SEVERITY_LABEL, type Triage } from '@albarakah/domain';
import { CameraShot, confirmAction, haptic, invalidate, uploadVisitPhoto } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { useMe } from '@/components/PortalShell';
import { api } from '@/lib/api';
import { brandName, normalisePhone } from '@/lib/brand';

type Draft = {
  name: string; phone: string; memberId: string; age: string; sex: Triage['sex'] | null; photo: Blob | null;
  area: CareAreaKey | null; symptoms: string[]; duration: Triage['duration'] | null; severity: Triage['severity'] | null; redFlags: string[]; note: string;
};
const BLANK: Draft = { name: '', phone: '', memberId: '', age: '', sex: null, photo: null, area: null, symptoms: [], duration: null, severity: null, redFlags: [], note: '' };
const STEPS = ['info', 'photo', 'what', 'since', 'bad'] as const;
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const SEVERITY_HINT: Record<Triage['severity'], string> = { MILD: 'I can go about my day', MODERATE: 'It gets in the way', SEVERE: 'It is hard to do anything' };
/** A half-filled form is wiped when the student walks away, so the next one never sees it. */
const IDLE_MS = 3 * 60_000;

/**
 * The kiosk's own screen for one student: who they are, a picture, three questions, then straight to the search for
 * a doctor. One thing per screen, big targets, no navigation to wander into. Nothing to pay here.
 */
export default function NewVisitPage() {
  const me = useMe();
  const org = me.org;
  const router = useRouter();
  const noun = (org.patientNoun || 'Patient').toLowerCase();
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>(BLANK);
  const [tried, setTried] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const areas = CARE_AREAS.filter((a) => me.careAreas.includes(a.key));
  const age = Number(d.age);
  const phone = normalisePhone(d.phone);
  const problems: Record<string, string | null> = {
    name: d.name.trim().length >= 2 ? null : 'Write the full name',
    phone: phone ? null : 'Enter an 11-digit mobile number, like 01712 345678',
    age: d.age !== '' && age >= 1 && age <= 120 ? null : 'Enter the age in years',
    sex: d.sex ? null : 'Choose one',
    memberId: org.memberIdRequired && !d.memberId.trim() ? `Enter the ${org.memberIdLabel.toLowerCase()}` : null,
  };
  const ok = [
    !Object.values(problems).some(Boolean),
    true,
    !!d.area && (d.symptoms.length > 0 || d.note.trim().length >= 3),
    !!d.duration,
    !!d.severity && (!d.redFlags.length || ack),
  ][step];

  const leave = useCallback(() => router.replace('/desk'), [router]);
  useEffect(() => {
    let t = setTimeout(leave, IDLE_MS);
    const awake = () => {
      clearTimeout(t);
      t = setTimeout(leave, IDLE_MS);
    };
    window.addEventListener('pointerdown', awake);
    window.addEventListener('keydown', awake);
    return () => {
      clearTimeout(t);
      window.removeEventListener('pointerdown', awake);
      window.removeEventListener('keydown', awake);
    };
  }, [leave]);

  async function stop() {
    if (d === BLANK || (await confirmAction({ title: 'Stop and start over?', message: 'What was filled in here will be cleared.', confirm: 'Clear and leave', destructive: true }))) leave();
  }
  function next() {
    if (!ok) return setTried(true);
    setTried(false);
    haptic('light');
    if (step < STEPS.length - 1) setStep(step + 1);
    else void send();
  }
  function back() {
    setTried(false);
    setError('');
    if (step) setStep(step - 1);
    else void stop();
  }

  async function send() {
    if (!d.area || !d.duration || !d.severity || !d.sex) return;
    setBusy(true);
    setError('');
    try {
      const photoKey = d.photo ? await uploadVisitPhoto(api, d.photo) : undefined;
      const label = careArea(d.area).label;
      const c = await api.post<{ id: string }>('/partner/sessions', {
        reason: (d.note.trim().length >= 3 ? d.note.trim() : [label, d.symptoms.join(', ')].filter(Boolean).join(': ')).slice(0, 500),
        triage: { forWhom: 'OTHER', age, sex: d.sex, area: d.area, symptoms: d.symptoms, duration: d.duration, severity: d.severity, redFlags: d.redFlags } satisfies Triage,
        patientName: d.name.trim(),
        patientPhone: phone,
        ...(d.memberId.trim() ? { memberId: d.memberId.trim() } : {}),
        ...(photoKey ? { photoKey } : {}),
      });
      haptic('success');
      invalidate('/partner/sessions');
      invalidate('/partner/patients');
      router.replace(`/session/${c.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const bad = (k: string) => (tried && problems[k] ? <small className="error" role="alert">{problems[k]}</small> : null);
  const first = d.name.trim().split(/\s+/)[0];

  return (
    <div className="kiosk" role="dialog" aria-modal="true" aria-label="See a doctor">
      <header className="kiosk-bar">
        <BrandMark brand={org} size={44} />
        <strong>{brandName(org)}</strong>
        <ol className="kiosk-dots" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'on' : undefined} />)}
        </ol>
        <button type="button" className="kiosk-x" onClick={() => void stop()}>Cancel</button>
      </header>

      <form className="kiosk-body" key={step} onSubmit={(e) => { e.preventDefault(); next(); }} noValidate>
        {step === 0 ? (
          <>
            <h1>Tell us who you are</h1>
            <div className="kiosk-form">
              <label className="field wide">Full name
                <input className="input" value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={80} autoComplete="off" autoFocus />{bad('name')}
              </label>
              <label className="field">Mobile number
                <input className="input" type="tel" inputMode="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} placeholder="01712 345678" autoComplete="off" />{bad('phone')}
              </label>
              <label className="field"><span>{org.memberIdLabel}{org.memberIdRequired ? '' : <small> (optional)</small>}</span>
                <input className="input" value={d.memberId} onChange={(e) => set('memberId', e.target.value)} maxLength={40} autoComplete="off" />{bad('memberId')}
              </label>
              <label className="field">Age
                <input className="input" inputMode="numeric" value={d.age} onChange={(e) => set('age', e.target.value.replace(/\D/g, '').slice(0, 3))} autoComplete="off" />{bad('age')}
              </label>
              <div className="field">Sex
                <div className="kiosk-three" role="radiogroup" aria-label="Sex">
                  {(['MALE', 'FEMALE', 'OTHER'] as const).map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={d.sex === v} onClick={() => set('sex', v)}>{v === 'MALE' ? 'Male' : v === 'FEMALE' ? 'Female' : 'Other'}</button>
                  ))}
                </div>{bad('sex')}
              </div>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <h1>{d.photo ? 'Happy with this picture?' : `Look at the camera, ${first}`}</h1>
            <p className="kiosk-lead">{d.photo ? 'Only the doctor and this centre see it.' : 'Press the round button. The picture is taken after three seconds, so the doctor knows who they are talking to.'}</p>
            <CameraShot value={d.photo} onShot={(b) => set('photo', b)} />
          </>
        ) : null}

        {step === 2 ? (
          <>
            <p className="kiosk-q">Question 1 of 3</p>
            <h1>What is bothering you?</h1>
            <div className="kiosk-choices" role="radiogroup" aria-label="What is bothering you?">
              {areas.map((a) => (
                <button key={a.key} type="button" role="radio" aria-checked={d.area === a.key} onClick={() => setD((x) => ({ ...x, area: a.key, symptoms: x.area === a.key ? x.symptoms : [] }))}>
                  <strong>{a.label}</strong><small>{a.hint}</small>
                </button>
              ))}
            </div>
            {d.area ? (
              <div className="kiosk-more" key={d.area}>
                <h2>Tap everything you feel</h2>
                <div className="kiosk-pills">
                  {careArea(d.area).symptoms.map((s) => (
                    <button key={s} type="button" aria-pressed={d.symptoms.includes(s)} onClick={() => set('symptoms', toggle(d.symptoms, s))}>{s}</button>
                  ))}
                </div>
                <label className="field"><span>Something else? <small>(optional)</small></span>
                  <input className="input" value={d.note} maxLength={500} onChange={(e) => set('note', e.target.value)} autoComplete="off" />
                </label>
              </div>
            ) : null}
            {tried && !ok ? <p className="error" role="alert">{d.area ? 'Tap at least one thing you feel, or write it.' : 'Choose the closest one.'}</p> : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <p className="kiosk-q">Question 2 of 3</p>
            <h1>How long have you felt this?</h1>
            <div className="kiosk-choices two" role="radiogroup" aria-label="How long">
              {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={d.duration === k} onClick={() => { set('duration', k); haptic('light'); setTried(false); setStep(4); }}><strong>{DURATION_LABEL[k]}</strong></button>
              ))}
            </div>
            {tried && !ok ? <p className="error" role="alert">Choose one.</p> : null}
          </>
        ) : null}

        {step === 4 ? (
          <>
            <p className="kiosk-q">Question 3 of 3</p>
            <h1>How bad is it now?</h1>
            <div className="kiosk-choices three" role="radiogroup" aria-label="How bad">
              {(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k) => (
                <button key={k} type="button" role="radio" data-level={k} aria-checked={d.severity === k} onClick={() => set('severity', k)}><strong>{SEVERITY_LABEL[k]}</strong><small>{SEVERITY_HINT[k]}</small></button>
              ))}
            </div>
            <div className="kiosk-more">
              <h2>Tap any of these if it is happening right now</h2>
              <div className="kiosk-pills danger">
                {RED_FLAGS.map((f) => (
                  <button key={f} type="button" aria-pressed={d.redFlags.includes(f)} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAck(false); }}>{f}</button>
                ))}
              </div>
              {d.redFlags.length ? (
                <div className="np-alarm" role="alert">
                  <strong>This may be an emergency. Tell the staff here now.</strong>
                  <span>Call <a href="tel:999">999</a> or go to the nearest hospital emergency. An online call cannot examine or treat this.</span>
                  <label className="row" style={{ gap: 10, alignItems: 'center' }}>
                    <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                    <span>Staff know. Find a doctor for advice while help is arranged.</span>
                  </label>
                </div>
              ) : null}
            </div>
            {tried && !ok ? <p className="error" role="alert">{d.severity ? 'Tell the staff, then tick the box.' : 'Choose how bad it is.'}</p> : null}
          </>
        ) : null}

        {error ? <p className="notice bad" role="alert">{error}</p> : null}
        {!org.isActive ? <p className="notice bad">This desk is paused, so new {noun}s cannot be sent.</p> : null}

        <footer className="kiosk-foot">
          <button type="button" className="kiosk-back" disabled={busy} onClick={back}>Back</button>
          <button type="submit" className="kiosk-next" disabled={busy || !org.isActive}>
            {busy ? 'Sending…' : step === 1 ? (d.photo ? 'Use this picture' : 'Skip the picture') : step === 4 ? 'Find a doctor' : 'Next'}
          </button>
        </footer>
      </form>
    </div>
  );
}
