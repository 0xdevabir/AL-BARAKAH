'use client';

import { fmtRelative, SearchField, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';

export interface PatientRow {
  id: string; name: string; phone: string; memberId: string | null; sex: string; birthYear: number | null;
  lastVisitAt: string; createdAt: string; visits: number; photoUrl: string | null;
}

/** Everyone who has ever seen a doctor from this centre, kept from their first visit. */
export default function PatientsPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setFind(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data: rows, pending, error } = useGet<PatientRow[]>(`/partner/patients${find ? `?q=${encodeURIComponent(find)}` : ''}`, { staleMs: 20_000 });
  return (
    <div className="page stack">
      <div>
        <h1 className="h1">{noun}s</h1>
        <p className="muted">A profile starts by itself on the first visit and keeps every visit after it.</p>
      </div>
      <SearchField value={q} onChange={setQ} placeholder={`Name, mobile or ${me.org.memberIdLabel}`} />
      {error ? <p className="error">{error.message}</p> : null}
      {pending && !rows ? <SkeletonList rows={6} /> : null}
      {rows && !rows.length ? <p className="empty-note">{find ? `Nobody matches “${find}”.` : `No ${noun.toLowerCase()}s yet. The first one appears after their visit is sent to a doctor.`}</p> : null}
      {rows?.length ? (
        <ul className="rows">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href={`/patients/${p.id}`}>
                <span className="ticket-avatar">{p.photoUrl ? <img src={p.photoUrl} alt="" /> : p.name.slice(0, 1).toUpperCase()}</span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong>{p.name}{p.memberId ? <small className="mono"> · {p.memberId}</small> : null}</strong>
                  <small>{[p.phone, `last visit ${fmtRelative(p.lastVisitAt)}`].filter(Boolean).join(' · ')}</small>
                </span>
                <span className="muted small">{p.visits} visit{p.visits === 1 ? '' : 's'}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
