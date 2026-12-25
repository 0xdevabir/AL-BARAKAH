'use client';

import { formatTk } from '@albarakah/domain';
import { fmtDay, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { monthName } from '@/components/MonthPicker';
import { useGet } from '@/lib/api';

export interface Invoice {
  id: string; number: string; month: string; sessions: number; amountPoisha: number; status: 'PENDING' | 'PAID' | string;
  dueAt: string; paidAt: string | null; method: string | null; reference: string | null;
}
interface Billing { running: { month: string; sessions: number; amountPoisha: number; billedOn: string }; duePoisha: number; invoices: Invoice[] }

/** The centre pays once a month: each finished doctor visit adds to the running total, and the bill closes at month end. */
export default function BillingPage() {
  const { data: b, error } = useGet<Billing>('/partner/billing', { staleMs: 30_000, pollMs: 60_000 });
  if (error) return <div className="page"><p className="error">{error.message}</p></div>;
  if (!b) return <div className="page"><SkeletonList rows={4} /></div>;
  const late = (i: Invoice) => i.status === 'PENDING' && new Date(i.dueAt).getTime() < Date.now();
  return (
    <div className="page stack">
      <div>
        <h1 className="h1">Billing</h1>
        <p className="muted">You pay per finished doctor visit, once a month. {'Missed and cancelled visits are free.'}</p>
      </div>
      <div className="bill-top">
        <section className="kpi brand">
          <small>{monthName(b.running.month)} so far</small>
          <b>{formatTk(b.running.amountPoisha)}</b>
          <span>{b.running.sessions} visit{b.running.sessions === 1 ? '' : 's'} · billed on {fmtDay(b.running.billedOn)}</span>
        </section>
        <section className="kpi">
          <small>To pay now</small>
          <b className={b.invoices.some(late) ? 'error' : undefined}>{formatTk(b.duePoisha)}</b>
          <span>{b.duePoisha ? 'Open a bill below for the details' : 'Nothing is due'}</span>
        </section>
      </div>
      <h2 className="h2">Monthly bills</h2>
      {!b.invoices.length ? <p className="empty-note">Your first bill appears here after the month ends.</p> : (
        <ul className="rows">
          {b.invoices.map((i) => (
            <li key={i.id}>
              <Link href={`/billing/${i.id}`}>
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong>{monthName(i.month)}</strong>
                  <small>{i.sessions} visit{i.sessions === 1 ? '' : 's'} · {i.status === 'PAID' ? `paid ${i.paidAt ? fmtDay(i.paidAt) : ''}` : `due ${fmtDay(i.dueAt)}`}</small>
                </span>
                <strong className="tnum">{formatTk(i.amountPoisha)}</strong>
                <span className={`stage-chip ${i.status === 'PAID' ? 'done' : late(i) ? 'missed' : 'waiting'}`}>{i.status === 'PAID' ? 'Paid' : late(i) ? 'Overdue' : 'To pay'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
