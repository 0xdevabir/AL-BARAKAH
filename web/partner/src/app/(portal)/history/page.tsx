'use client';

import { fmtDay, fmtTime, SearchField, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { type SessionRow, STAGE_LABEL, stageOf } from '@/lib/brand';
import { MonthPicker, thisMonth } from '@/components/MonthPicker';

/** Every session the centre sent, a month at a time, searchable by name, ID or reference. */
export default function HistoryPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [month, setMonth] = useState(thisMonth);
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const { data: rows, pending } = useGet<SessionRow[]>(`/partner/sessions?scope=month&month=${month}${applied ? `&q=${encodeURIComponent(applied)}` : ''}`, { staleMs: 30_000 });

  const days = useMemo(() => {
    const m = new Map<string, SessionRow[]>();
    for (const r of rows ?? []) {
      const k = fmtDay(r.createdAt);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m];
  }, [rows]);

  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">History</h1>
          <p className="muted">{rows ? `${rows.length} session${rows.length === 1 ? '' : 's'}` : ' '}</p>
        </div>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); setApplied(q.trim()); }}>
        <SearchField value={q} onChange={(v) => { setQ(v); if (!v) setApplied(''); }} placeholder={`${noun} name, ${me.org.memberIdLabel} or reference`} />
      </form>
      {pending && !rows ? <SkeletonList rows={5} /> : null}
      {rows && !rows.length ? <p className="empty-note">No sessions {applied ? `matching “${applied}”` : 'this month'}.</p> : null}
      {days.map(([day, list], di) => (
        <section key={day} className="day-group" style={{ animationDelay: `${Math.min(di, 5) * 40}ms` }}>
          <h2>{day}</h2>
          <ul className="rows">
            {list.map((r) => {
              const st = stageOf(r);
              return (
                <li key={r.id}>
                  <Link href={`/session/${r.id}`}>
                    <span className="row-time mono">{fmtTime(r.createdAt)}</span>
                    <span className="grow" style={{ minWidth: 0 }}>
                      <strong>{r.patientName ?? noun}{r.memberId ? <small className="mono"> · {r.memberId}</small> : null}</strong>
                      <small>{r.areaLabel}{r.doctor ? ` · ${r.doctor}` : ''} · sent by {r.sentBy}</small>
                    </span>
                    <span className={`stage-chip ${st}`}>{STAGE_LABEL[st]}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
