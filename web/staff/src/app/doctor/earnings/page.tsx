'use client';

import { formatTk } from '@albarakah/domain';
import { EmptyState, fmtDay, fmtTime, LargeTitle, plural, SkeletonList, StatTile } from '@albarakah/ui';
import { useId, useMemo, useState } from 'react';
import { Icon } from '@/components/Icon';
import { useGet } from '@/lib/api';
import { downloadCsv } from '@/lib/app';
import type { Earnings } from '@/lib/doctor';

const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const monthOf = (d: string | Date) => new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const ENTRY: Record<string, string> = { EARNING: 'Session', ADJUSTMENT: 'Adjustment', PAYOUT: 'Paid out' };
const signed = (poisha: number) => `${poisha < 0 ? '−' : '+'}${formatTk(Math.abs(poisha))}`;
const sum = (rows: Earnings['entries']) => rows.reduce((a, e) => a + e.amountPoisha, 0);

/** A day with several sessions is one line until it is opened. */
function Day({ day, rows }: { day: string; rows: Earnings['entries'] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const one = rows.length === 1 ? rows[0]! : null;
  const inPayout = rows.every((e) => e.payoutId);
  if (one) {
    return (
      <div>
        <span className="cell-main">
          <strong>{day}</strong>
          <span className="cell-sub">{one.note || ENTRY[one.type] || one.type}{one.type !== 'PAYOUT' && inPayout ? ', in a payout' : ''}</span>
        </span>
        <strong className="mono" style={{ color: one.amountPoisha < 0 ? 'var(--danger)' : undefined }}>{signed(one.amountPoisha)}</strong>
      </div>
    );
  }
  return (
    <div className={`earn-day${open ? ' open' : ''}`}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <span className="cell-main">
          <strong>{day}</strong>
          <span className="cell-sub">{plural(rows.length, 'session')}{inPayout ? ', in a payout' : ''}</span>
        </span>
        <strong className="mono">{signed(sum(rows))}</strong>
        <Icon name="down" size={16} />
      </button>
      <div className="fold" id={id} inert={!open}>
        <ul>
          {rows.map((e) => (
            <li key={e.id}><span>{fmtTime(e.createdAt)}, {e.note || ENTRY[e.type] || e.type}</span><span className="mono">{signed(e.amountPoisha)}</span></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Sessions of one day together; payouts and adjustments stay on their own line. */
function byDay(rows: Earnings['entries']) {
  const days = new Map<string, [string, string, Earnings['entries']]>();
  for (const e of rows) {
    const day = fmtDay(e.createdAt);
    const key = e.type === 'EARNING' ? day : e.id;
    const at = days.get(key);
    if (at) at[2].push(e);
    else days.set(key, [key, day, [e]]);
  }
  return [...days.values()];
}

/**
 * Each completed session credits the doctor's share here. At month end the pharmacy drafts one payout per doctor
 * from everything not yet paid, and marks it paid once the money is sent.
 */
export default function DoctorEarnings() {
  const { data, pending, error } = useGet<Earnings>('/doctor/earnings', { pollMs: 120_000 });
  const [shown, setShown] = useState(1);
  const months = useMemo(() => {
    const by = new Map<string, Earnings['entries']>();
    for (const e of data?.entries ?? []) {
      const m = monthOf(e.createdAt);
      by.set(m, [...(by.get(m) ?? []), e]);
    }
    return [...by];
  }, [data]);

  return (
    <>
      <LargeTitle
        sub={data ? `You keep ${100 - data.commissionPct}% of each session fee` : undefined}
        action={data?.entries.length ? (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => downloadCsv('earnings', [
              ['Date', 'Type', 'Amount (Tk)', 'Note', 'In a payout'],
              ...data.entries.map((e) => [fmtDay(e.createdAt), ENTRY[e.type] ?? e.type, e.amountPoisha / 100, e.note ?? '', e.payoutId ? 'Yes' : 'No']),
            ])}
          >
            Export CSV
          </button>
        ) : undefined}
      >
        Earnings
      </LargeTitle>
      {error ? <p className="error">{error.message}</p> : null}
      {pending ? <SkeletonList rows={4} /> : null}
      {data ? (
        <>
          <div className={`stats${data.pendingPayoutPoisha ? ' three' : ''}`}>
            <StatTile label={`Earned in ${monthName(data.month).split(' ')[0]}`} value={formatTk(data.earnedMonthPoisha)} hint={plural(data.sessionsMonth, 'session')} />
            <StatTile label="Not yet in a payout" value={formatTk(data.unpaidPoisha)} hint="Paid after month end" />
            {data.pendingPayoutPoisha ? <StatTile label="Payout on its way" value={formatTk(data.pendingPayoutPoisha)} tone="warn" hint="Being sent to you" /> : null}
          </div>

          <p className="group-label">Monthly payouts</p>
          {data.payouts.length ? (
            <div className="group">
              {data.payouts.map((p) => (
                <div key={p.id}>
                  <span className="cell-main">
                    <strong>{monthName(p.month)}</strong>
                    <span className="cell-sub">
                      {p.sessions} session{p.sessions === 1 ? '' : 's'}
                      {p.status === 'PAID' && p.paidAt ? `, paid ${fmtDay(p.paidAt)}${p.method ? ` by ${p.method}` : ''}${p.reference ? `, ref ${p.reference}` : ''}` : ''}
                    </span>
                  </span>
                  <span style={{ textAlign: 'right' }}>
                    <strong className="mono">{formatTk(p.amountPoisha)}</strong>
                    <span className={`chip ${p.status === 'PAID' ? 'ok' : 'warn'}`} style={{ display: 'block', marginTop: 4 }}>{p.status === 'PAID' ? 'Paid' : 'Processing'}</span>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted small">Your first payout is drafted after the month you complete your first session.</p>
          )}

          {data.entries.length ? (
            months.slice(0, shown).map(([month, rows]) => (
            <section key={month}>
            <p className="group-label">{month} <b>{formatTk(rows.reduce((a, e) => a + (e.type === 'PAYOUT' ? 0 : e.amountPoisha), 0))} earned</b></p>
            <div className="group cv">
              {byDay(rows).map(([key, day, list]) => <Day key={key} day={day} rows={list} />)}
            </div>
            </section>
            ))
          ) : (
            <EmptyState icon="wallet" title="No earnings yet">Each session you complete is added here.</EmptyState>
          )}
          {months.length > shown ? (
            <button type="button" className="btn ghost block" style={{ marginTop: 14 }} onClick={() => setShown(shown + 3)}>Show earlier months</button>
          ) : null}
        </>
      ) : null}
    </>
  );
}
