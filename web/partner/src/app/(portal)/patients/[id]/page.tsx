'use client';

import { fmtDay, haptic, invalidate, say, SkeletonList, toast, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { BackLink } from '@/components/BackLink';
import { Face } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { normalisePhone, people, showPhone } from '@/lib/brand';
import { glide, knownPerson, move, startWith } from '@/lib/motion';

interface Visit { id: string; code: string; startsAt: string; specialty: string | null; reason: string | null; doctor: string | null; diagnosis: string; medicines: string[] }
interface Patient {
  id: string; name: string; phone: string; memberId: string | null; sex: string; birthYear: number | null; photoUrl: string | null;
  allergies: string; conditions: string; medications: string; createdAt: string; lastVisitAt: string; visits: Visit[];
}
const HEALTH = [
  { key: 'allergies', label: 'Allergies', ask: 'Medicines, food or anything else' },
  { key: 'conditions', label: 'Long-term conditions', ask: 'Asthma, diabetes, high blood pressure' },
  { key: 'medications', label: 'Regular medicines', ask: 'Name and how often' },
] as const;
const SEX: Record<string, string> = { MALE: 'Male', FEMALE: 'Female', OTHER: 'Other' };

/** One person's record: what doctors need to know before the call, and every visit since the first. */
export default function PatientPage() {
  useLang();
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const router = useRouter();
  const noun = say(me.org.patientNoun || 'Patient');
  const { data: p, error, refetch } = useGet<Patient>(`/partner/patients/${id}`, { staleMs: 10_000 });
  const [form, setForm] = useState<Pick<Patient, 'name' | 'phone' | 'allergies' | 'conditions' | 'medications'> | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened from the list: their face and name are already known, so they are never replaced by a grey box.
  const known = knownPerson();
  const who = p ?? (known?.id === id ? known : null);
  const flip = (next: typeof form) => move('keep', () => flushSync(() => setForm(next)));

  async function save() {
    if (!form || !p) return;
    const phone = form.phone.trim() ? normalisePhone(form.phone) : '';
    if (phone === null) return toast('Enter an 11-digit mobile number, like 01712 345678', 'bad');
    setBusy(true);
    try {
      await api.patch(`/partner/patients/${id}`, { ...form, phone });
      invalidate('/partner/patients');
      await refetch();
      flip(null);
      toast('Record saved');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="page stack"><BackLink href="/patients">{people(noun)}</BackLink><p className="error">{say(error.message)}</p></div>;
  const age = p?.birthYear ? new Date().getFullYear() - p.birthYear : null;
  const facts = !p ? [] : [
    [say(me.org.memberIdLabel), p.memberId], [say('Mobile'), p.phone ? showPhone(p.phone) : null], [say('Age'), age != null ? say`About ${age}` : null],
    [say('Sex'), SEX[p.sex] ? say(SEX[p.sex]!) : null], [say('First visit'), fmtDay(p.createdAt)],
  ].filter((f): f is [string, string] => !!f[1]);

  return (
    <div className="page stack">
      <BackLink href="/patients">{people(noun)}</BackLink>
      <div className="record">
        <aside className="record-who">
          <Face name={who?.name} photo={who?.photoUrl} className="record-face" />
          <h1 className="h1">{who?.name ?? ' '}</h1>
          {p ? <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null}
          {p && me.org.isActive ? (
            <Link href="/new" className="btn primary block record-go" onClick={glide('open', () => router.push('/new'), () => { haptic('light'); startWith(p); })}>{say('See a doctor now')}</Link>
          ) : null}
        </aside>

        {!p ? <div><SkeletonList rows={5} /></div> : (
          <div className="record-body">
            <section className="card-soft record-health">
              <header>
                <div><h2>{form ? say('Edit record') : say('Health notes')}</h2><p className="muted small">{say('The doctor reads this before the call.')}</p></div>
                {!form ? <button type="button" className="btn small" onClick={() => flip({ name: p.name, phone: p.phone ? showPhone(p.phone) : '', allergies: p.allergies, conditions: p.conditions, medications: p.medications })}>{say('Edit')}</button> : null}
              </header>
              {form ? (
                <form className="stack" onSubmit={(e) => { e.preventDefault(); void save(); }}>
                  <div className="np-two">
                    <label className="field">{say('Name')}<input className="input" required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                    <label className="field">{say('Mobile')}<input className="input" type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
                  </div>
                  {HEALTH.map((h) => (
                    <label key={h.key} className="field">{say(h.label)}<textarea className="input" rows={2} maxLength={500} placeholder={say(h.ask)} value={form[h.key]} onChange={(e) => setForm({ ...form, [h.key]: e.target.value })} /></label>
                  ))}
                  <div className="record-save">
                    <button type="button" className="btn" disabled={busy} onClick={() => flip(null)}>{say('Cancel')}</button>
                    <button type="submit" className="btn primary" disabled={busy}>{busy ? say('Saving…') : say('Save record')}</button>
                  </div>
                </form>
              ) : (
                <dl className="health">
                  {HEALTH.map((h) => <div key={h.key} data-alert={h.key === 'allergies' && p.allergies ? '' : undefined}><dt>{say(h.label)}</dt><dd className={p[h.key] ? undefined : 'none'}>{p[h.key] || say('None noted')}</dd></div>)}
                </dl>
              )}
            </section>

            <section>
              <h2 className="group-title">{p.visits.length ? say`${p.visits.length} visit${p.visits.length === 1 ? '' : 's'}` : say('Visits')}</h2>
              {!p.visits.length ? <p className="empty-note">{say('No finished visit yet. Each one is added here with its prescription.')}</p> : (
                <ol className="timeline">
                  {p.visits.map((v) => (
                    <li key={v.id}>
                      <time dateTime={v.startsAt}>{fmtDay(v.startsAt)}</time>
                      <Link href={`/session/${v.id}`}>
                        <strong>{v.diagnosis || v.reason || say('Visit')}</strong>
                        {v.medicines.length ? <span className="timeline-meds">{v.medicines.map((m) => <span key={m}>{m}</span>)}</span> : <small>{say('No medicine given')}</small>}
                        {v.doctor ? <small>{v.doctor}</small> : null}
                      </Link>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
