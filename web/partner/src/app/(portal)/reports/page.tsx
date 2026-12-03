'use client';

import { formatTk } from '@albarakah/domain';
import { BarList, fmtDay, fmtTime, SkeletonList, statusLabel } from '@albarakah/ui';
import Link from 'next/link';
import { useState } from 'react';
import { MonthPicker, monthName, thisMonth } from '@/components/MonthPicker';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import type { SessionRow } from '@/lib/brand';

interface Report {
  month: string;
  totals: { requests: number; completed: number; noShow: number; cancelled: number; amountPoisha: number; uniquePatients: number; avgWaitMinutes: number | null };
  byArea: { label: string; sessions: number }[];
  byDay: { day: string; sessions: number }[];
}

/** The month at a glance for the centre's owner: usage, what kind of care, and what is owed. */
export default function ReportsPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [month, setMonth] = useState(thisMonth);
  const owner = me.user.partnerRole === 'OWNER';
  const { data: r, pending, error } = useGet<Report>(owner ? `/partner/report?month=${month}` : null, { staleMs: 60_000 });
  const { data: rows } = useGet<SessionRow[]>(owner ? `/partner/sessions?scope=month&month=${month}` : null, { staleMs: 60_000 });

  if (!owner) return <div className="page"><p className="empty-note">Reports are for the centre&rsquo;s owner account.</p><Link href="/desk" className="btn">Back to the desk</Link></div>;

  function download() {
    if (!rows) return;
    const lines = [
      ['Date', 'Time', 'Reference', noun, me.org.memberIdLabel, 'Care', 'Doctor', 'Status', 'Billed (Tk)'],
      ...[...rows].reverse().map((s) => [fmtDay(s.createdAt), fmtTime(s.createdAt), s.code, s.patientName ?? '', s.memberId ?? '', s.areaLabel, s.doctor ?? '', statusLabel(s.status), s.status === 'COMPLETED' ? (s.feePoisha / 100).toFixed(2) : '0']),
    ];
    const csv = lines.map((l) => l.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv' }));
    a.download = `${me.org.code}-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const max = Math.max(1, ...(r?.byDay.map((d) => d.sessions) ?? [1]));
  const done = r && r.totals.requests ? Math.round((r.totals.completed / r.totals.requests) * 100) : 0;

  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">Reports</h1>
          <p className="muted">{monthName(month)}</p>
        </div>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      {pending && !r ? <SkeletonList rows={4} /> : null}
      {r ? (
        <>
          <div className="kpis">
            <div className="kpi brand"><small>{month === thisMonth() ? 'Owed so far' : 'Amount due'}</small><b>{formatTk(r.totals.amountPoisha)}</b><span>{r.totals.completed} completed session{r.totals.completed === 1 ? '' : 's'}</span></div>
            <div className="kpi"><small>{noun}s seen</small><b>{r.totals.uniquePatients}</b><span>{r.totals.requests} requests</span></div>
            <div className="kpi"><small>Completed</small><b>{done}%</b><span>{r.totals.noShow} missed · {r.totals.cancelled} cancelled</span></div>
            <div className="kpi"><small>Average wait</small><b>{r.totals.avgWaitMinutes != null ? `${r.totals.avgWaitMinutes} min` : '—'}</b><span>until a doctor joined</span></div>
          </div>
          <section className="card-soft">
            <h3>Sessions per day</h3>
            {r.byDay.length ? (
              <div className="day-bars">
                {r.byDay.map((d, i) => (
                  <span key={d.day} title={`${d.day}: ${d.sessions}`} style={{ '--h': `${(d.sessions / max) * 100}%`, animationDelay: `${i * 20}ms` } as React.CSSProperties}>
                    <i />
                    <small>{Number(d.day.slice(8))}</small>
                  </span>
                ))}
              </div>
            ) : <p className="muted small">No sessions yet this month.</p>}
          </section>
          {r.byArea.length ? (
            <section className="card-soft">
              <h3>What {noun.toLowerCase()}s came for</h3>
              <BarList items={r.byArea.map((a) => ({ label: a.label, value: a.sessions }))} />
            </section>
          ) : null}
          <button type="button" className="btn block" disabled={!rows?.length} onClick={download}>Download the month (CSV)</button>
          <p className="muted small center">Only sessions a doctor completed are billed. BarakaBari sends the invoice after the month ends.</p>
        </>
      ) : null}
    </div>
  );
}
