'use client';

import { CARE_AREAS } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, fmtDay, fmtTime, formatTk, num, say, SkeletonList, statusLabel, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { Count } from '@/components/Count';
import { DayChart, dhakaToday } from '@/components/DayChart';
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
/** The whole month, so quiet days show as gaps. */
function monthDays(r: Report) {
  const [y, m] = r.month.split('-').map(Number) as [number, number];
  const by = new Map(r.byDay.map((d) => [d.day, d.sessions]));
  const today = dhakaToday();
  return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
    const day = `${r.month}-${String(i + 1).padStart(2, '0')}`;
    return { day, sessions: by.get(day) ?? 0, ahead: day > today };
  });
}

/** The month at a glance for the centre's admin: usage, what kind of care, and what is owed. */
export default function ReportsPage() {
  useLang();
  const me = useMe();
  const noun = say(me.org.patientNoun || 'Patient');
  const [month, setMonth] = useMonth();
  const admin = me.user.partnerRole === 'OWNER';
  const { data: r, pending, error } = useGet<Report>(admin ? `/partner/report?month=${month}` : null, { staleMs: 60_000 });
  const { data: before } = useGet<Report>(admin ? `/partner/report?month=${shiftMonth(month, -1)}` : null, { staleMs: 300_000 });
  const { data: rows } = useGet<SessionRow[]>(admin ? `/partner/sessions?scope=month&month=${month}` : null, { staleMs: 60_000 });

  if (!admin) return <div className="page stack"><p className="empty-note">{say('Reports are for the centre’s admins.')}</p><Link href="/desk" className="btn">{say('Back to the desk')}</Link></div>;

  function download() {
    if (!rows) return;
    const lines = [
      [say('Date'), say('Time'), say('Reference'), noun, say(me.org.memberIdLabel), say('Care'), say('Doctor'), say('Status'), say('Billed (Tk)')],
      ...[...rows].reverse().map((s) => [fmtDay(s.createdAt), fmtTime(s.createdAt), s.code, s.patientName ?? '', s.memberId ?? '', s.areaLabel, s.doctor ?? '', statusLabel(s.status), s.status === 'COMPLETED' ? (s.feePoisha / 100).toFixed(2) : '0']),
    ];
    // A cell that starts like a formula is written as text, so a spreadsheet never runs what a patient typed.
    const cell = (c: string) => `"${(/^[=+\-@\t]/.test(c) ? `'${c}` : c).replaceAll('"', '""')}"`;
    const csv = lines.map((l) => l.map((c) => cell(String(c))).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv' }));
    a.download = say`${me.org.code}-${month}.csv`;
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
          <h1 className="h1">{say('Reports')}</h1>
          <p className="muted">{say('How the centre used its doctors.')}</p>
        </div>
        <MonthPicker value={month} onChange={setMonth} />
      </div>
      {error ? <p className="error">{say(error.message)}</p> : null}
      <div className="month-body stack">
        {pending && !r ? <SkeletonList rows={4} /> : null}
        {r && t && !t.requests ? (
          <div className="empty"><strong>{say`No visits in ${monthName(month)}`}</strong><p>{now ? say('The first visit sent from the desk starts this report.') : say('Use the arrows to look at another month.')}</p></div>
        ) : null}
        {r && t?.requests ? (
          <>
            <div className="report">
              <section className="card-soft report-main">
                <h2>{say('Finished visits')}</h2>
                <p className="report-big"><b><Count to={t.completed} /></b>
                  <span>{change === null ? (now ? say('so far this month') : say`in ${monthName(month).split(' ')[0]}`) : change === 0 ? say`The same as ${prev}` : say`${Math.abs(change)} ${change > 0 ? 'more' : 'fewer'} than ${prev}`}</span>
                </p>
                <DayChart key={r.month} days={monthDays(r)} />
              </section>
              <dl className="card-soft report-facts">
                <div className="money"><dt>{now ? say('To pay so far') : say('Billed')}</dt><dd><Count to={t.amountPoisha} format={formatTk} /></dd></div>
                <div><dt>{say`${noun}s seen`}</dt><dd>{num(t.uniquePatients)}</dd></div>
                <div><dt>{say('Wait for a doctor')}</dt><dd>{t.avgWaitMinutes == null ? say('Not known') : t.avgWaitMinutes < 1 ? say('Under 1 min') : say`${t.avgWaitMinutes} min`}</dd></div>
                <div><dt>{say('Missed the call')}</dt><dd>{num(t.noShow)}</dd></div>
                <div><dt>{say('Cancelled')}</dt><dd>{num(t.cancelled)}</dd></div>
              </dl>
            </div>
            {r.byArea.length ? (
              <section className="card-soft">
                <h2>{say`What ${noun.toLowerCase()}s came for`}</h2>
                <ul className="areas">
                  {r.byArea.map((a, i) => {
                    const key = CARE_AREAS.find((c) => c.label === a.label)?.key;
                    return (
                      <li key={a.label} style={{ '--w': a.sessions / most, '--i': i } as React.CSSProperties}>
                        {key ? <span className="area-glyph" style={{ '--hue': AREA_HUE[key] } as React.CSSProperties}><AreaIcon area={key} /></span> : <span />}
                        <span className="grow"><strong>{say(a.label)}</strong><i /></span>
                        <b className="tnum">{num(a.sessions)}</b>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
            <div className="report-foot">
              <p className="muted small">{say('Only finished visits are billed.')}</p>
              <button type="button" className="btn" disabled={!rows?.length} onClick={download}>{say('Download every visit (CSV)')}</button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
