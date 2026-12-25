'use client';

import { Back, haptic, invalidate, Skeleton, toast } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { HealthCard } from '@/components/HealthCard';
import { api, useGet } from '@/lib/api';
import { useSignedIn } from '@/lib/auth';

export interface Health {
  dateOfBirth: string | null; sex: string; weightKg: number | null; bloodGroup: string;
  allergies: string; conditions: string; medications: string; updatedAt: string | null;
}
const BLOOD = ['A+', 'B+', 'AB+', 'O+', 'A-', 'B-', 'AB-', 'O-'].map((v) => ({ value: v, label: v.replace('-', '−') }));
const SEX = [{ value: 'FEMALE', label: 'Female' }, { value: 'MALE', label: 'Male' }, { value: 'OTHER', label: 'Other' }];
const NOTES = [
  { key: 'allergies', label: 'Allergies', hint: 'Medicines or foods', often: ['None known', 'Penicillin', 'Sulfa', 'Aspirin', 'Eggs', 'Prawns'] },
  { key: 'conditions', label: 'Long-term conditions', hint: 'Anything a doctor treats you for', often: ['Diabetes', 'High blood pressure', 'Asthma', 'Thyroid', 'Heart disease', 'Kidney disease', 'Pregnancy'] },
  { key: 'medications', label: 'Medicines you take now', hint: 'Name and dose, e.g. Metformin 500 mg twice daily', often: [] },
] as const;

const words = (s: string) => s.split(',').map((w) => w.trim()).filter(Boolean);
const has = (s: string, w: string) => words(s).some((x) => x.toLowerCase() === w.toLowerCase());

/** One choice of a few; tapping it again leaves the question unanswered. */
function Choice({ label, options, value, onChange, grid }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void; grid?: boolean }) {
  return (
    <div className={`tap-set${grid ? ' four' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => { haptic('light'); onChange(value === o.value ? '' : o.value); }}>{o.label}</button>
      ))}
    </div>
  );
}

/** What the doctor sees before the call. Filling it in once saves repeating it on every consultation. */
export default function HealthPage() {
  const user = useSignedIn('/account/health');
  const { data, error } = useGet<Health>(user ? '/me/health' : null);
  const [f, setF] = useState<Health | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !f) setF(data); }, [data, f]);
  useEffect(() => {
    if (!changed) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [changed]);

  if (error && !f) return <div className="page stack"><Back href="/account">Account</Back><p className="error" role="alert">{error.message}</p></div>;
  if (!f || !user) return <div className="page stack"><Skeleton h={36} w="60%" /><Skeleton h={190} r={26} /><Skeleton h={300} r={18} /></div>;

  const set = (part: Partial<Health>) => { setF({ ...f, ...part }); setChanged(true); };
  const tap = (key: 'allergies' | 'conditions', w: string) => {
    haptic('light');
    const now = words(f[key]);
    const none = 'None known';
    if (has(f[key], w)) set({ [key]: now.filter((x) => x.toLowerCase() !== w.toLowerCase()).join(', ') });
    // "None known" and a named allergy cannot both be true.
    else set({ [key]: w === none ? none : [...now.filter((x) => x !== none), w].join(', ') });
  };

  async function save() {
    if (!f) return;
    setBusy(true);
    try {
      await api.put('/me/health', {
        dateOfBirth: f.dateOfBirth ? f.dateOfBirth.slice(0, 10) : '',
        sex: f.sex, weightKg: f.weightKg, bloodGroup: f.bloodGroup,
        allergies: f.allergies.trim(), conditions: f.conditions.trim(), medications: f.medications.trim(),
      });
      invalidate('/me/health');
      haptic('success');
      setChanged(false);
      toast('Saved. Your doctor sees this before each visit.');
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page stack screen health-page">
      <Back href="/account">Account</Back>
      <h1 className="title">Health profile</h1>
      <p className="muted lead">Only doctors you book can see this. Leave out anything you are unsure of.</p>
      <HealthCard name={user.name} health={f} />

      <section className="card ask">
        <h2>Blood group</h2>
        <Choice grid label="Blood group" options={BLOOD} value={f.bloodGroup} onChange={(bloodGroup) => set({ bloodGroup })} />
      </section>
      <section className="card ask">
        <h2>About you</h2>
        <Choice label="Sex" options={SEX} value={f.sex} onChange={(sex) => set({ sex })} />
        <div className="ask-pair">
          <label className="field">Date of birth
            <input className="input" type="date" max={new Date().toISOString().slice(0, 10)} value={f.dateOfBirth?.slice(0, 10) ?? ''} onChange={(e) => set({ dateOfBirth: e.target.value || null })} />
          </label>
          <label className="field">Weight in kg
            <input className="input num" type="number" inputMode="decimal" min={0.5} max={400} step={0.1} placeholder="e.g. 62" value={f.weightKg ?? ''} onChange={(e) => set({ weightKg: e.target.value ? Number(e.target.value) : null })} />
          </label>
        </div>
      </section>
      {NOTES.map((n) => (
        <section key={n.key} className="card ask">
          <h2 id={`ask-${n.key}`}>{n.label}</h2>
          {n.often.length ? (
            <div className="tap-set" role="group" aria-label={`Common ${n.label.toLowerCase()}`}>
              {n.often.map((w) => <button key={w} type="button" aria-pressed={has(f[n.key], w)} onClick={() => tap(n.key as 'allergies', w)}>{w}</button>)}
            </div>
          ) : null}
          <textarea className="input" aria-labelledby={`ask-${n.key}`} maxLength={500} rows={n.often.length ? 1 : 2} placeholder={n.hint} value={f[n.key]} onChange={(e) => set({ [n.key]: e.target.value })} />
        </section>
      ))}

      {changed ? (
        <div className="dock">
          <span className="grow dock-say"><strong>Not saved yet</strong></span>
          <button className="btn primary" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      ) : null}
    </div>
  );
}
