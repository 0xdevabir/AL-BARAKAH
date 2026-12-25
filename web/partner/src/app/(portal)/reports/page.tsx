'use client';

import { CARE_AREAS, formatTk } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, fmtDay, fmtTime, SkeletonList, statusLabel } from '@albarakah/ui';
import Link from 'next/link';
import { useState } from 'react';
import { Count } from '@/components/Count';
import { MonthPicker, monthName, shiftMonth, thisMonth, useMonth } from '@/components/MonthPicker';
import { useMe } from '@/components/PortalShell';
import { useGet } from '@/lib/api';
import type { SessionRow } from '@/lib/brand';

interface Report {
  month: string;
  totals: { requests: number; completed: number; noShow: number; cancelled: number; amountPoisha: number; uniquePatients: number; avgWaitMinutes: number | null };
  byArea: { label: string; sessions: number }[];
  byDay: { day: string; sessions: number }[];
}
const visits = (n: number) => `${n} visit${n === 1 ? '' : 's'}`;

/** Every day of the month as a bar. Touch or point at a day to read it; nothing is hidden behind the pointer alone. */
function DayChart({ report }: { report: Report }) {
  const [at, setAt] = useState<string | null>(null);
  const [y, m] = report.month.split('-').map(Number) as [number, number];
  const by = new Map(report.byDay.map((d) => [d.day, d.sessions]));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
    const day = `${report.month}-${String(i + 1).padStart(2, '0')}`;
    return { day, n: by.get(day) ?? 0, ahead: day > today };
  });
  const top = Math.max(1, ...days.map((d) => d.n));
  const busiest = days.reduce((a, b) => (b.n > a.n ? b : a));
  const shown = days.find((d) => d.day === at) ?? busiest;
  return (
    <div>
      <p className="chart-read" aria-live="polite">
        <b>{visits(shown.n)}</b> {at ? 'on' : 'on the busiest day,'} {fmtDay(`${shown.day}T12:00:00+06:00`)}
      </p>
      <div className="chart-plot" onPointerLeave={() => setAt(null)}>
        <span className="chart-top">{top}</span>
        {days.map((d, i) => (
          <button
            key={d.day} type="button" disabled={d.ahead} data-on={shown.day === d.day || undefined} aria-label={`${fmtDay(`${d.day}T12:00:00+06:00`)}: ${visits(d.n)}`}
            onPointerEnter={() => setAt(d.day)} onFocus={() => setAt(d.day)} onClick={() => setAt(d.day)}
            style={{ '--h': d.n / top, '--i': i } as React.CSSProperties}
          >
            <i />
            {i === 0 || (i + 1) % 5 === 0 ? <small>{i + 1}</small> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The month at a glance for the centre's owner: usage, what kind of care, and what is owed. */
export default function ReportsPage() {
  const me = useMe();
  const noun = me.org.patientNoun || 'Patient';
  const [month, setMonth] = useMonth();
  const owner = me.user.partnerRole === 'OWNER';
  const { data: r, pending, error } = useGet<Report>(owner ? `/partner/report?month=${month}` : null, { staleMs: 60_000 });
  const { data: before } = useGet<Report>(owner ? `/partner/report?month=${shiftMonth(month, -1)}` : null, { staleMs: 300_000 });
  const { data: rows } = useGet<SessionRow[]>(owner ? `/partner/sessions?scope=month&month=${month}` : null, { staleMs: 60_000 });

  if (!owner) return <div className="page stack"><p className="empty-note">Reports are for the centre&rsquo;s owner account.</p><Link href="/desk" className="btn">Back to the desk</Link></div>;

  function download() {
    if (!rows) return;
    const lines = [
      ['Date', 'Time', 'Reference', noun, me.org.memberIdLabel, 'Care', 'Doctor', 'Status', 'Billed (Tk)'],
      ...[...rows].reverse().map((s) => [fmtDay(s.createdAt), fmtTime(s.createdAt), s.code, s.patientName ?? '', s.memberId ?? '', s.areaLabel, s.doctor ?? '', statusLabel(s.status), s.status === 'COMPLETED' ? (s.feePoisha / 100).toFixed(2) : '0']),
    ];
    // A cell that starts like a formula is written as text, so a spreadsheet never runs what a patient typed.
    const cell = (c: string) => `"${(/^[=+\-@\t]/.test(c) ? `'${c}` : c).replaceAll('"', '""')}"`;
    const csv = lines.map((l) => l.map((c) => cell(String(c))).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv' }));
    a.download = `${me.org.code}-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const t = r?.totals;
  const now = month === thisMonth();
  const prev = monthName(shiftMonth(month, -1)).split(' ')[0];
  // A month still running is not compared with a full one: that would always look like a fall.
  const change = t && before && !now && before.totals.completed ? t.completed - before.totals.completed : null;
  const most = Math.max(1, ...(r?.byArea.map((a) => a.sessions) ?? []));

  return (
    <div className="page stack">
      <div className="head-row">
        <div>
          <h1 className="h1">Reports</h1>
          <p className="muted">How the centre used its doctors.</p>
        </div>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      <div className="month-body stack">
        {pending && !r ? <SkeletonList rows={4} /> : null}
        {r && t && !t.requests ? (
          <div className="empty"><strong>No visits in {monthName(month)}</strong><p>{now ? 'The first visit sent from the desk starts this report.' : 'Use the arrows to look at another month.'}</p></div>
        ) : null}
        {r && t?.requests ? (
          <>
            <div className="report">
              <section className="card-soft report-main">
                <h2>Finished visits</h2>
                <p className="report-big"><b><Count to={t.completed} /></b>
                  <span>{change === null ? (now ? 'so far this month' : `in ${monthName(month).split(' ')[0]}`) : change === 0 ? `The same as ${prev}` : `${Math.abs(change)} ${change > 0 ? 'more' : 'fewer'} than ${prev}`}</span>
                </p>
                <DayChart key={r.month} report={r} />
              </section>
              <dl className="card-soft report-facts">
                <div className="money"><dt>{now ? 'To pay so far' : 'Billed'}</dt><dd><Count to={t.amountPoisha} format={formatTk} /></dd></div>
                <div><dt>{noun}s seen</dt><dd>{t.uniquePatients}</dd></div>
                <div><dt>Wait for a doctor</dt><dd>{t.avgWaitMinutes == null ? 'Not known' : t.avgWaitMinutes < 1 ? 'Under 1 min' : `${t.avgWaitMinutes} min`}</dd></div>
                <div><dt>Missed the call</dt><dd>{t.noShow}</dd></div>
                <div><dt>Cancelled</dt><dd>{t.cancelled}</dd></div>
              </dl>
            </div>
            {r.byArea.length ? (
              <section className="card-soft">
                <h2>What {noun.toLowerCase()}s came for</h2>
                <ul className="areas">
                  {r.byArea.map((a, i) => {
                    const key = CARE_AREAS.find((c) => c.label === a.label)?.key;
                    return (
                      <li key={a.label} style={{ '--w': a.sessions / most, '--i': i } as React.CSSProperties}>
                        {key ? <span className="area-glyph" style={{ '--hue': AREA_HUE[key] } as React.CSSProperties}><AreaIcon area={key} /></span> : <span />}
                        <span className="grow"><strong>{a.label}</strong><i /></span>
                        <b className="tnum">{a.sessions}</b>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            <div className="report-foot">
              <p className="muted small">Only finished visits are billed.</p>
              <button type="button" className="btn" disabled={!rows?.length} onClick={download}>Download every visit (CSV)</button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
