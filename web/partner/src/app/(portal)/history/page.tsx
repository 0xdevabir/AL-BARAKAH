'use client';

import { fmtDay, fmtTime, num, say, SearchField, SkeletonList, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { Face } from '@/components/Face';
import { MonthPicker, monthName, useMonth } from '@/components/MonthPicker';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import { type SessionRow, STAGE_LABEL, type Stage, stageOf } from '@/lib/brand';
import { move } from '@/lib/motion';

const FILTERS: { key: Stage | 'all'; label: string }[] = [
  { key: 'all', label: 'Everyone' }, { key: 'done', label: 'Seen' }, { key: 'missed', label: 'Missed the call' }, { key: 'cancelled', label: 'Cancelled' },
];

/** Every visit the centre sent, a month at a time, searchable by name, ID or reference. */
export default function HistoryPage() {
  useLang();
  const me = useMe();
  const noun = say(me.org.patientNoun || 'Patient');
  const [month, setMonth] = useMonth();
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<Stage | 'all'>('all');
  useEffect(() => {
    const t = setTimeout(() => setFind(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data: rows, pending, error } = useGet<SessionRow[]>(`/partner/sessions?scope=month&month=${month}${find ? `&q=${encodeURIComponent(find)}` : ''}`, { staleMs: 30_000 });

  const count = useMemo(() => {
    const n = { all: rows?.length ?? 0 } as Record<Stage | 'all', number>;
    for (const r of rows ?? []) n[stageOf(r)] = (n[stageOf(r)] ?? 0) + 1;
    return n;
  }, [rows]);
  const days = useMemo(() => {
    const m = new Map<string, SessionRow[]>();
    for (const r of rows ?? []) {
      if (only !== 'all' && stageOf(r) !== only) continue;
      const k = fmtDay(r.createdAt);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m];
  }, [rows, only]);

  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">{say('History')}</h1>
          <p className="muted">{say('Every visit sent from this centre, with its prescription.')}</p>
        </div>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      <div className="history-tools">
        <SearchField value={q} onChange={setQ} placeholder={say`Name, ${me.org.memberIdLabel} or reference`} />
        <div className="filters" role="radiogroup" aria-label={say('Show')}>
          {FILTERS.map((f) => f.key === 'all' || count[f.key] || only === f.key ? (
            <button key={f.key} type="button" role="radio" aria-checked={only === f.key} onClick={() => move('person', () => flushSync(() => setOnly(f.key)))}>
              {say(f.label)} <b>{num(count[f.key] ?? 0)}</b>
            </button>
          ) : null)}
        </div>
      </div>
      {error ? <p className="error">{say(error.message)}</p> : null}
      <div className="month-body stack">
        {pending && !rows ? <SkeletonList rows={5} /> : null}
        {rows && !days.length ? (
          <div className="empty">
            <strong>{find ? say`Nothing matches “${find}” in ${monthName(month)}` : only !== 'all' ? say('None this month') : say`No visits in ${monthName(month)}`}</strong>
            <p>{find ? say('Search looks at one month at a time. Try another month.') : say('Use the arrows to look at another month.')}</p>
          </div>
        ) : null}
        {days.map(([day, list]) => (
          <section key={day}>
            <h2 className="group-title">{day} <small>{say`${list.length} visit${list.length === 1 ? '' : 's'}`}</small></h2>
            <ul className="visits">
              {list.map((r) => {
                const st = stageOf(r);
                return (
                  <li key={r.id}>
                    <Link href={`/session/${r.id}`}>
                      <time dateTime={r.createdAt}>{fmtTime(r.createdAt)}</time>
                      <span className="ticket-who">
                        <Face name={r.patientName} className="ticket-avatar" />
                        {r.doctor ? <Face name={r.doctor} photo={r.doctorPhoto} className="ticket-doc" /> : null}
                      </span>
                      <span className="grow">
                        <strong>{r.patientName ?? noun}</strong>
                        <small>{r.doctor ? say`${r.areaLabel} with ${r.doctor}` : say(r.areaLabel)}</small>
                      </span>
                      {r.memberId ? <span className="visits-id">{r.memberId}</span> : null}
                      <span className={`stage-chip ${st}`}>{say(STAGE_LABEL[st])}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
