'use client';

import {
  CARE_AREAS, type CareAreaKey, careArea, DURATION_LABEL, RED_FLAGS, routeArea, SEVERITY_LABEL, type Triage,
} from '@albarakah/domain';
import { haptic, invalidate, Segmented, Sheet, toast } from '@albarakah/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { normalisePhone } from '@/lib/brand';

interface Status { available: boolean; doctorsOnDuty: number; matching: number; responseMinutes: number }

type Draft = {
  name: string; memberId: string; phone: string; age: string; sex: Triage['sex']; area: CareAreaKey | null;
  symptoms: string[]; duration: Triage['duration']; severity: Triage['severity']; redFlags: string[]; note: string;
};
const blank = (): Draft => ({
  name: '', memberId: '', phone: '', age: '', sex: 'MALE', area: null, symptoms: [], duration: 'TODAY', severity: 'MILD', redFlags: [], note: '',
});
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const STEPS = ['Patient', 'Problem', 'Urgency', 'Send'] as const;

/**
 * Registers a patient at the desk and sends them to the live doctors. Four short steps, the same questions the
 * patient app asks, so the doctor sees the same triage summary. Nothing to pay: the centre is billed monthly.
 */
export function NewPatient({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const router = useRouter();
  const org = me.org;
  const noun = org.patientNoun || 'Patient';
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft>(blank);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const age = Number(d.age);
  const routed = d.area && d.age !== '' ? routeArea({ age, area: d.area }) : d.area;
  const { data: s } = useGet<Status>(open ? `/consultations/instant/status${routed ? `?area=${routed}` : ''}` : null, { staleMs: 15_000, pollMs: 20_000 });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const areas = CARE_AREAS.filter((a) => me.careAreas.includes(a.key));
  const area = d.area ? careArea(d.area) : null;
  const phoneOk = !d.phone.trim() || !!normalisePhone(d.phone);

  const valid = [
    d.name.trim().length >= 2 && d.age !== '' && Number.isInteger(age) && age >= 0 && age <= 120 && (!org.memberIdRequired || !!d.memberId.trim()) && phoneOk,
    !!d.area && (d.symptoms.length > 0 || d.note.trim().length >= 3),
    !d.redFlags.length || ack,
    true,
  ];

  function close() {
    if (busy) return;
    onClose();
  }

  function reset() {
    setStep(0);
    setD(blank());
    setAck(false);
    setError('');
  }

  async function send() {
    if (!d.area) return;
    setBusy(true);
    setError('');
    const triage: Triage = { forWhom: 'OTHER', age, sex: d.sex, area: d.area, symptoms: d.symptoms, duration: d.duration, severity: d.severity, redFlags: d.redFlags };
    const reason = d.note.trim() || [careArea(d.area).label, ...d.symptoms].join(': ').slice(0, 500);
    try {
      const c = await api.post<{ id: string }>('/partner/sessions', {
        reason: reason.length >= 3 ? reason : `${careArea(d.area).label} consultation`,
        triage,
        patientName: d.name.trim(),
        ...(d.memberId.trim() ? { memberId: d.memberId.trim() } : {}),
        ...(d.phone.trim() ? { patientPhone: normalisePhone(d.phone) } : {}),
      });
      haptic('success');
      toast(`${d.name.trim()} is on the doctors’ board`);
      invalidate('/partner/sessions');
      reset();
      onClose();
      router.push(`/session/${c.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={close} title={`New ${noun.toLowerCase()}`}>
      <div className="stack np">
        <ol className="np-steps" aria-label="Steps">
          {STEPS.map((t, i) => (
            <li key={t} className={i === step ? 'on' : i < step ? 'done' : undefined} aria-current={i === step ? 'step' : undefined}>
              {i < step ? <button type="button" onClick={() => setStep(i)}>{t}</button> : t}
            </li>
          ))}
        </ol>

        {step === 0 ? (
          <div className="stack np-step" key="s0">
            <label className="field">
              {noun}&rsquo;s full name
              <input className="input" value={d.name} onChange={(e) => set('name', e.target.value)} maxLength={80} autoComplete="off" autoFocus />
            </label>
            <div className="np-two">
              <label className="field">
                <span>{org.memberIdLabel}{org.memberIdRequired ? '' : <small> (optional)</small>}</span>
                <input className="input mono" value={d.memberId} onChange={(e) => set('memberId', e.target.value)} maxLength={40} autoComplete="off" />
              </label>
              <label className="field">
                <span>Age <small>(years)</small></span>
                <input className="input" inputMode="numeric" value={d.age} onChange={(e) => set('age', e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="21" />
              </label>
            </div>
            <div className="field">
              Sex
              <Segmented label="Sex" value={d.sex} onChange={(v) => set('sex', v)} options={[{ value: 'MALE', label: 'Male' }, { value: 'FEMALE', label: 'Female' }, { value: 'OTHER', label: 'Other' }]} />
            </div>
            <label className="field">
              <span>{noun}&rsquo;s phone <small>(optional, for a WhatsApp follow-up)</small></span>
              <input className="input" inputMode="tel" value={d.phone} onChange={(e) => set('phone', e.target.value)} placeholder="01712 345678" />
              {!phoneOk ? <small className="error">Enter a Bangladeshi mobile number</small> : null}
            </label>
          </div>
        ) : null}

        {step === 1 ? (
          <div className="stack np-step" key="s1">
            <div className="field">
              What is it mostly about?
              <div className="np-areas" role="radiogroup" aria-label="Care area">
                {areas.map((a) => (
                  <button key={a.key} type="button" role="radio" aria-checked={d.area === a.key} className={`np-area${d.area === a.key ? ' on' : ''}`}
                    onClick={() => setD((x) => ({ ...x, area: a.key, symptoms: x.area === a.key ? x.symptoms : [] }))}>
                    <strong>{a.label}</strong>
                    <small>{a.hint}</small>
                  </button>
                ))}
              </div>
            </div>
            {area ? (
              <>
                <div className="field">
                  <span>Symptoms <small>pick all that apply</small></span>
                  <div className="np-pills">
                    {area.symptoms.map((sym) => (
                      <button key={sym} type="button" aria-pressed={d.symptoms.includes(sym)} className={d.symptoms.includes(sym) ? 'on' : undefined} onClick={() => set('symptoms', toggle(d.symptoms, sym))}>{sym}</button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  Since when?
                  <div className="np-pills" role="radiogroup" aria-label="Since when">
                    {(Object.keys(DURATION_LABEL) as Triage['duration'][]).map((k) => (
                      <button key={k} type="button" role="radio" aria-checked={d.duration === k} className={d.duration === k ? 'on' : undefined} onClick={() => set('duration', k)}>{DURATION_LABEL[k]}</button>
                    ))}
                  </div>
                </div>
                <label className="field">
                  <span>Notes for the doctor <small>(optional)</small></span>
                  <textarea className="input" rows={3} maxLength={500} value={d.note} onChange={(e) => set('note', e.target.value)} placeholder="e.g. temperature 101°F since last night, took paracetamol" />
                </label>
              </>
            ) : null}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="stack np-step" key="s2">
            <div className="field">
              How bad is it?
              <Segmented label="Severity" value={d.severity} onChange={(v) => set('severity', v)} options={(Object.keys(SEVERITY_LABEL) as Triage['severity'][]).map((k) => ({ value: k, label: SEVERITY_LABEL[k] }))} />
            </div>
            <div className="field">
              Any of these right now?
              <div className="np-pills danger">
                {RED_FLAGS.map((f) => (
                  <button key={f} type="button" aria-pressed={d.redFlags.includes(f)} className={d.redFlags.includes(f) ? 'on' : undefined} onClick={() => { set('redFlags', toggle(d.redFlags, f)); setAck(false); }}>{f}</button>
                ))}
              </div>
            </div>
            {d.redFlags.length ? (
              <div className="np-alarm" role="alert">
                <strong>This may be an emergency.</strong>
                <span>Call <a href="tel:999">999</a> or take the {noun.toLowerCase()} to the nearest hospital emergency now. A video call cannot examine or treat this.</span>
                <label className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                  <span className="small">Understood. Send to a doctor for advice while help is arranged.</span>
                </label>
              </div>
            ) : null}
          </div>
        ) : null}

        {step === 3 && area ? (
          <div className="stack np-step" key="s3">
            <div className="np-summary">
              <div><span>{noun}</span><strong>{d.name.trim()}{d.memberId.trim() ? <small className="mono"> · {d.memberId.trim()}</small> : null}</strong></div>
              <div><span>Age &amp; sex</span><strong>{age} y, {d.sex.toLowerCase()}</strong></div>
              <div><span>Doctor</span><strong>{careArea(routed ?? d.area).specialty}</strong></div>
              <div><span>Problem</span><strong>{[...d.symptoms, d.note.trim()].filter(Boolean).join(', ') || area.label}</strong></div>
              <div><span>For</span><strong>{DURATION_LABEL[d.duration]} · {SEVERITY_LABEL[d.severity]}</strong></div>
            </div>
            {routed && routed !== d.area ? <p className="muted small" style={{ margin: 0 }}>Under 13s go to a child doctor first.</p> : null}
            <p className={`np-avail${s?.available ? ' on' : ''}`}>
              <i aria-hidden="true" />
              {!s ? 'Checking who is online…'
                : !s.available ? 'No doctor is online right now. Please try again in a few minutes.'
                : s.matching > 0 ? `${s.matching} suitable doctor${s.matching === 1 ? ' is' : 's are'} online. The first to pick up joins in about ${s.responseMinutes} minutes.`
                : `${s.doctorsOnDuty} general doctor${s.doctorsOnDuty === 1 ? ' is' : 's are'} online and will be alerted.`}
            </p>
          </div>
        ) : null}

        {error ? <p className="error" role="alert">{error}</p> : null}

        <div className="row" style={{ gap: 8 }}>
          {step > 0 ? <button className="btn" type="button" disabled={busy} onClick={() => setStep(step - 1)}>Back</button> : null}
          {step < STEPS.length - 1 ? (
            <button className="btn primary grow brand-btn" type="button" disabled={!valid[step]} onClick={() => setStep(step + 1)}>Next</button>
          ) : (
            <button className="btn primary grow brand-btn" type="button" disabled={busy || !s?.available || !org.isActive} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Send to a doctor'}
            </button>
          )}
        </div>
      </div>
    </Sheet>
  );
}
