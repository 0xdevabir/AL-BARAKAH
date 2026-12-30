'use client';

import { fmtDay, formatTk, say, SkeletonList, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Count } from '@/components/Count';
import { Tick } from '@/components/Face';
import { monthName } from '@/components/MonthPicker';
import { useGet } from '@/lib/api';
import { glide } from '@/lib/motion';

export interface Invoice {
  id: string; number: string; month: string; sessions: number; amountPoisha: number; status: 'PENDING' | 'PAID' | string;
  dueAt: string; paidAt: string | null; method: string | null; reference: string | null;
}
interface Billing { running: { month: string; sessions: number; amountPoisha: number; billedOn: string }; duePoisha: number; invoices: Invoice[] }

const isLate = (i: Invoice) => i.status === 'PENDING' && new Date(i.dueAt).getTime() < Date.now();
const visits = (n: number) => say`${n} visit${n === 1 ? '' : 's'}`;

/** The centre pays once a month: each finished doctor visit adds to the running total, and the bill closes at month end. */
export default function BillingPage() {
  useLang();
  const router = useRouter();
  const { data: b, error } = useGet<Billing>('/partner/billing', { staleMs: 30_000, pollMs: 60_000 });
  const open = (id: string) => ({ href: `/billing/${id}`, onClick: glide('person', () => router.push(`/billing/${id}`)) });
  const due = b?.invoices.filter((i) => i.status === 'PENDING').sort((x, y) => x.dueAt.localeCompare(y.dueAt)) ?? [];
  const late = due.some(isLate);
  const [y, m] = (b?.running.month ?? '2000-01').split('-').map(Number) as [number, number];
  const length = new Date(y, m, 0).getDate();
  const today = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(8));

  return (
    <div className="page stack">
      <div>
        <h1 className="h1">{say('Billing')}</h1>
        <p className="muted">{say('You pay for finished doctor visits, once a month. Missed and cancelled visits are free.')}</p>
      </div>
      {error ? <p className="error">{say(error.message)}</p> : null}
      {!b && !error ? <SkeletonList rows={4} /> : null}
      {b ? (
        <>
          <div className="bill-top">
            <section className="running">
              <h2>{say`${monthName(b.running.month).split(' ')[0]} so far`}</h2>
              <p className="running-sum"><Count to={b.running.amountPoisha} format={formatTk} /></p>
              <p>{say`${visits(b.running.sessions)} finished`}</p>
              <div className="running-month" role="img" aria-label={say`Day ${today} of ${length}`}>
                {Array.from({ length }, (_, i) => <i key={i} data-past={i < today || undefined} style={{ '--i': i } as React.CSSProperties} />)}
              </div>
              <p className="running-when">{say`The bill comes on ${fmtDay(b.running.billedOn)}`}</p>
            </section>
            <section className={`to-pay${late ? ' late' : due.length ? ' due' : ' clear'}`}>
              {due.length ? (
                <>
                  <h2>{late ? say('Overdue') : say('To pay now')}</h2>
                  <p className="running-sum"><Count to={b.duePoisha} format={formatTk} /></p>
                  <p>{late ? say('It was due') : say('Pay by')} {fmtDay(due[0]!.dueAt)}</p>
                  <Link className="btn primary" {...open(due[0]!.id)}>{say`Open the ${monthName(due[0]!.month).split(' ')[0]} bill`}</Link>
                </>
              ) : (
                <>
                  <span className="to-pay-mark"><Tick /></span>
                  <h2>{say('Nothing to pay')}</h2>
                  <p>{b.invoices.length ? say('Every bill so far is paid.') : say('Your first bill comes after the month ends.')}</p>
                </>
              )}
            </section>
          </div>
          {b.invoices.length ? (
            <section>
              <h2 className="group-title">{say('Monthly bills')}</h2>
              <ul className="visits bills">
                {b.invoices.map((i) => (
                  <li key={i.id}>
                    <Link {...open(i.id)}>
                      <span className="grow">
                        <strong>{monthName(i.month)}</strong>
                        <small>{visits(i.sessions)}, {i.status === 'PAID' ? say`paid ${i.paidAt ? fmtDay(i.paidAt) : ''}` : say`due ${fmtDay(i.dueAt)}`}</small>
                      </span>
                      <strong className="tnum">{formatTk(i.amountPoisha)}</strong>
                      <span className={`stage-chip ${i.status === 'PAID' ? 'done' : isLate(i) ? 'missed' : 'waiting'}`}>{i.status === 'PAID' ? say('Paid') : isLate(i) ? say('Overdue') : say('To pay')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
