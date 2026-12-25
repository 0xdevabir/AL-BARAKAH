'use client';

import { formatTk } from '@albarakah/domain';
import { EmptyState, fmtDay, LargeTitle, SkeletonList, StatTile } from '@albarakah/ui';
import { useMemo, useState } from 'react';
import { useGet } from '@/lib/api';
import { downloadCsv } from '@/lib/app';
import type { Earnings } from '@/lib/doctor';

const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const monthOf = (d: string | Date) => new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const ENTRY: Record<string, string> = { EARNING: 'Session', ADJUSTMENT: 'Adjustment', PAYOUT: 'Paid out' };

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
          <div className="stats three">
            <StatTile label={`Earned in ${monthName(data.month).split(' ')[0]}`} value={formatTk(data.earnedMonthPoisha)} hint={`${data.sessionsMonth} session${data.sessionsMonth === 1 ? '' : 's'}`} />
            <StatTile label="Not yet in a payout" value={formatTk(data.unpaidPoisha)} hint="Paid after month end" />
            <StatTile label="Payout on its way" value={formatTk(data.pendingPayoutPoisha)} tone={data.pendingPayoutPoisha ? 'warn' : undefined} />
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
              {rows.map((e) => (
                <div key={e.id}>
                  <span className="cell-main">
                    <strong>{ENTRY[e.type] ?? e.type}</strong>
                    <span className="cell-sub">{fmtDay(e.createdAt)}{e.note ? `, ${e.note}` : ''}{e.type !== 'PAYOUT' && e.payoutId ? ', in a payout' : ''}</span>
                  </span>
                  <strong className="mono" style={{ color: e.amountPoisha < 0 ? 'var(--danger)' : undefined }}>
                    {e.amountPoisha < 0 ? '−' : '+'}{formatTk(Math.abs(e.amountPoisha))}
                  </strong>
                </div>
              ))}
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
