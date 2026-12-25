'use client';

import { fmtDay, invalidate, SkeletonList, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';

interface Visit { id: string; code: string; startsAt: string; specialty: string | null; reason: string | null; doctor: string | null; diagnosis: string; medicines: string[] }
interface Patient {
  id: string; name: string; phone: string; memberId: string | null; sex: string; birthYear: number | null; photoUrl: string | null;
  allergies: string; conditions: string; medications: string; createdAt: string; lastVisitAt: string; visits: Visit[];
}
const HEALTH = [
  { key: 'allergies', label: 'Allergies', empty: 'None noted' },
  { key: 'conditions', label: 'Long-term conditions', empty: 'None noted' },
  { key: 'medications', label: 'Regular medicines', empty: 'None noted' },
] as const;

/** One student's record: what doctors need to know before the call, and every visit since the first. */
export default function PatientPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const { data: p, error, refetch } = useGet<Patient>(`/partner/patients/${id}`, { staleMs: 10_000 });
  const [form, setForm] = useState<Pick<Patient, 'name' | 'phone' | 'allergies' | 'conditions' | 'medications'> | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!form) return;
    setBusy(true);
    try {
      await api.patch(`/partner/patients/${id}`, form);
      invalidate('/partner/patients');
      await refetch();
      setForm(null);
      toast('Profile saved');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="page stack"><p className="error">{error.message}</p><Link href="/patients" className="btn">Back</Link></div>;
  if (!p) return <div className="page"><SkeletonList rows={5} /></div>;
  const age = p.birthYear ? new Date().getFullYear() - p.birthYear : null;
  return (
    <div className="page stack">
      <div className="crumbs"><Link href="/patients">‹ {noun}s</Link></div>
      <section className="pt-head rise">
        <span className="pt-photo">{p.photoUrl ? <img src={p.photoUrl} alt={`Latest picture of ${p.name}`} /> : p.name.slice(0, 1).toUpperCase()}</span>
        <div className="grow" style={{ minWidth: 0 }}>
          <h1 className="h1">{p.name}</h1>
          <p className="muted">{[p.memberId ? `${me.org.memberIdLabel} ${p.memberId}` : null, age ? `about ${age} y` : null, p.sex ? p.sex.toLowerCase() : null, p.phone].filter(Boolean).join(' · ')}</p>
          <p className="muted small">First seen {fmtDay(p.createdAt)} · {p.visits.length} visit{p.visits.length === 1 ? '' : 's'}</p>
        </div>
        {!form ? <button type="button" className="btn small" onClick={() => setForm({ name: p.name, phone: p.phone, allergies: p.allergies, conditions: p.conditions, medications: p.medications })}>Edit profile</button> : null}
      </section>

      {form ? (
        <form className="card-soft stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="np-two">
            <label className="field">Name<input className="input" required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="field">Mobile<input className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          </div>
          {HEALTH.map((h) => (
            <label key={h.key} className="field">{h.label}<textarea className="input" rows={2} maxLength={500} value={form[h.key]} onChange={(e) => setForm({ ...form, [h.key]: e.target.value })} /></label>
          ))}
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => setForm(null)}>Cancel</button>
            <button type="submit" className="btn primary brand-btn" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
          </div>
        </form>
      ) : (
        <section className="card-soft">
          <h3>The doctor sees this before the call</h3>
          <dl className="kv">
            {HEALTH.map((h) => <div key={h.key} style={{ display: 'contents' }}><dt>{h.label}</dt><dd className={h.key === 'allergies' && p.allergies ? 'error' : undefined}>{p[h.key] || <span className="muted">{h.empty}</span>}</dd></div>)}
          </dl>
        </section>
      )}

      <h2 className="h2">Visits</h2>
      {!p.visits.length ? <p className="empty-note">No finished visit yet.</p> : (
        <ul className="rows">
          {p.visits.map((v) => (
            <li key={v.id}>
              <Link href={`/session/${v.id}`}>
                <span className="row-time">{fmtDay(v.startsAt)}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong>{v.diagnosis || v.reason || 'Visit'}</strong>
                  <small>{[v.doctor, v.medicines.length ? v.medicines.join(', ') : 'No medicine'].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="mono muted small">{v.code}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
