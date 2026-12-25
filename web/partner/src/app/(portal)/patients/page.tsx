'use client';

import { fmtRelative, haptic, SearchField, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Face } from '@/components/Face';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { showPhone } from '@/lib/brand';
import { glide, knownPerson, openPerson, startWith } from '@/lib/motion';

export interface PatientRow {
  id: string; name: string; phone: string; memberId: string | null; sex: string; birthYear: number | null;
  lastVisitAt: string; createdAt: string; visits: number; photoUrl: string | null;
}

const dhakaDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
/** People are looked for by when they were last here, so the list is cut the same way. */
function byRecency(rows: PatientRow[]) {
  const today = dhakaDay(new Date());
  const week = Date.now() - 7 * 86_400_000;
  const groups: [string, PatientRow[]][] = [['Here today', []], ['In the last week', []], ['Earlier', []]];
  for (const r of rows) {
    const at = new Date(r.lastVisitAt);
    groups[dhakaDay(at) === today ? 0 : at.getTime() > week ? 1 : 2]![1].push(r);
  }
  return groups.filter(([, list]) => list.length);
}

/** Everyone who has ever seen a doctor from this centre, kept from their first visit. */
export default function PatientsPage() {
  const me = useMe();
  const router = useRouter();
  const noun = me.org.patientNoun || 'Patient';
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setFind(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data: rows, pending, error } = useGet<PatientRow[]>(`/partner/patients${find ? `?q=${encodeURIComponent(find)}` : ''}`, { staleMs: 20_000 });
  const last = knownPerson()?.id;
  const groups = !rows ? [] : find ? [[`${rows.length} found`, rows] as const] : byRecency(rows);

  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">{noun}s</h1>
          <p className="muted">A record starts by itself on the first visit and keeps every visit after it.</p>
        </div>
        <div className="head-find"><SearchField value={q} onChange={setQ} placeholder={`Name, mobile or ${me.org.memberIdLabel}`} /></div>
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      {pending && !rows ? <SkeletonList rows={6} /> : null}
      {rows && !rows.length ? (
        <div className="empty">
          <Face className="empty-face" />
          <strong>{find ? `Nobody matches “${find}”` : `No ${noun.toLowerCase()}s yet`}</strong>
          <p>{find ? 'Try part of the name, or the last digits of the mobile number.' : 'The first record appears when someone is sent to a doctor from the desk.'}</p>
        </div>
      ) : null}
      {groups.map(([title, list]) => list.length ? (
        <section key={title}>
          <h2 className="group-title">{title}</h2>
          <ul className="people">
            {list.map((p) => (
              <li key={p.id}>
                <Link href={`/patients/${p.id}`} onClick={glide('person', () => router.push(`/patients/${p.id}`), (el) => openPerson(p, el))}>
                  <Face name={p.name} photo={p.photoUrl} className={`person-face${p.id === last ? ' here' : ''}`} />
                  <span className="grow">
                    <strong>{p.name}</strong>
                    <small>{p.memberId ?? (p.phone ? showPhone(p.phone) : 'No ID or mobile saved')}</small>
                    <small>{p.visits ? `${p.visits} visit${p.visits === 1 ? '' : 's'}, last ${fmtRelative(p.lastVisitAt)}` : `Came ${fmtRelative(p.lastVisitAt)}`}</small>
                  </span>
                </Link>
                {me.org.isActive ? (
                  <Link
                    href="/new" className="person-go" aria-label={`Start a visit for ${p.name}`}
                    onClick={glide('open', () => router.push('/new'), (el) => { haptic('light'); openPerson(p, el); startWith(p); })}
                  >See a doctor</Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null)}
      {rows && rows.length === 100 ? <p className="muted small center">Showing the latest 100. Search to find anyone else.</p> : null}
    </div>
  );
}
