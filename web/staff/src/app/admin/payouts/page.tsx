'use client';

import { formatTk } from '@albarakah/domain';
import { confirmAction, EmptyState, fmtDay, invalidate, LargeTitle, promptText, Sheet, SkeletonList, StatTile, toast, plural, useFlip } from '@albarakah/ui';
import { useState } from 'react';
import { dhakaMonth, monthName, MonthStep, shiftMonth } from '@/components/MonthStep';
import { api, useGet } from '@/lib/api';
import { downloadCsv, message, poishaToTk, tkToPoisha } from '@/lib/app';
import type { Earnings, Payout } from '@/lib/doctor';

interface Row extends Payout { doctor: { id: string; specialty: string; name: string; phone: string } }
interface Month { month: string; payouts: Row[]; totals: { pendingPoisha: number; paidPoisha: number; unpaidPoisha: number } }
type Ledger = Earnings & { doctor: { id: string; specialty: string; name: string } };

const ENTRY = { EARNING: 'Visit', ADJUSTMENT: 'Adjustment', PAYOUT: 'Paid out' } as const;

/** Doctors' month-end pay: every completed session is credited at once; payouts gather a closed month's credits. */
export default function PayoutsPage() {
  const [month, setMonth] = useState(() => shiftMonth(dhakaMonth(), -1));
  const { data, pending, stale, error } = useGet<Month>(`/admin/payouts?month=${month}`, { pollMs: 120_000, keep: true });
  const [doctor, setDoctor] = useState<Row['doctor'] | null>(null);
  const list = useFlip<HTMLDivElement>();
  const [busy, setBusy] = useState(false);
  const closed = month < dhakaMonth();

  async function draft() {
    if (!(await confirmAction({ title: `Draft payouts for ${monthName(month)}?`, message: 'Every doctor’s unpaid sessions and adjustments up to the end of that month are gathered into one payout each.', confirm: 'Draft payouts' }))) return;
    setBusy(true);
    try {
      const r = await api.post<{ drafted: number }>('/admin/payouts/draft', { month });
      toast(r.drafted ? `${plural(r.drafted, 'payout')} drafted` : 'Nothing new to pay for that month');
      invalidate('/admin/payouts');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function pay(p: Row) {
    const method = await promptText({ title: `Pay ${p.doctor.name} ${formatTk(p.amountPoisha)}`, message: 'How was it paid?', placeholder: 'bKash, bank transfer, cash…', confirm: 'Next', required: true });
    if (!method) return;
    const reference = await promptText({ title: 'Transaction reference', message: 'bKash TrxID or bank reference (optional).', placeholder: 'e.g. 9A7XK2LQ', confirm: 'Mark paid' });
    if (reference === null) return;
    try {
      await api.post(`/admin/payouts/${p.id}/pay`, { method, reference });
      toast('Marked paid');
      invalidate('/admin/payouts');
      invalidate('/admin/doctors');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  function exportCsv() {
    if (!data) return;
    downloadCsv(`doctor-payouts-${data.month}`, [
      ['Doctor', 'Specialty', 'Phone', 'Sessions', 'Amount (Tk)', 'Status', 'Paid on', 'Method', 'Reference'],
      ...data.payouts.map((p) => [p.doctor.name, p.doctor.specialty, p.doctor.phone, String(p.sessions), poishaToTk(p.amountPoisha), p.status === 'PAID' ? 'Paid' : 'Pending', p.paidAt ? fmtDay(p.paidAt) : '', p.method ?? '', p.reference ?? '']),
    ]);
  }

  return (
    <>
      <LargeTitle
        sub="Each completed visit is credited to the doctor; pay them once the month ends"
        action={
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="btn small" disabled={stale || !data?.payouts.length} onClick={exportCsv}>Export</button>
            <button type="button" className="btn primary small" disabled={!closed || busy} title={closed ? undefined : 'This month is still running'} onClick={() => void draft()}>
              {busy ? 'Drafting…' : 'Draft payouts'}
            </button>
          </span>
        }
      >
        Doctor payouts
      </LargeTitle>
      <div className="toolbar"><MonthStep month={month} onChange={setMonth} /></div>
      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={4} /> : null}
      {data ? (
        <div className={`fades${stale ? ' stale' : ''}`}>
          <div className="stats" style={{ marginBottom: 12 }}>
            <StatTile label="To pay" value={formatTk(data.totals.pendingPoisha)} tone={data.totals.pendingPoisha ? 'warn' : undefined} hint={plural(data.payouts.filter((p) => p.status === 'PENDING').length, 'doctor')} />
            <StatTile label="Paid" value={formatTk(data.totals.paidPoisha)} tone="ok" />
            <StatTile label="Not yet in a payout" value={formatTk(data.totals.unpaidPoisha)} hint="All doctors, up to today" />
          </div>
          {!data.payouts.length ? (
            <EmptyState icon="wallet" title={`No payouts for ${monthName(data.month)}`}>
              {closed ? 'Payouts are drafted automatically a few hours after the month ends. Tap “Draft payouts” to do it now.' : 'This month is still running.'}
            </EmptyState>
          ) : (
            <div ref={list} className="group flip pairs">
              {data.payouts.map((p) => (
                <div key={p.id} data-k={p.id}>
                  <button type="button" className="cell-main row-btn" onClick={() => setDoctor(p.doctor)}>
                    <strong>{p.doctor.name}</strong>
                    <span className="cell-sub">
                      {p.doctor.specialty}, {plural(p.sessions, 'visit')}
                      {p.status === 'PAID' ? `, paid ${p.paidAt ? fmtDay(p.paidAt) : ''}${p.method ? ` by ${p.method}` : ''}${p.reference ? ` (${p.reference})` : ''}` : ''}
                    </span>
                  </button>
                  <span className="cell-end">
                    <strong className="mono">{formatTk(p.amountPoisha)}</strong>
                    {p.status === 'PAID' ? <span className="chip ok swap">Paid</span> : <button type="button" className="btn primary small" onClick={() => void pay(p)}>Mark paid</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}
      <Sheet open={!!doctor} onClose={() => setDoctor(null)} title="Doctor’s pay">
        {doctor ? <DoctorLedger doctor={doctor} /> : null}
      </Sheet>
    </>
  );
}

function DoctorLedger({ doctor }: { doctor: Row['doctor'] }) {
  const { id } = doctor;
  const { data, error } = useGet<Ledger>(`/admin/doctors/${id}/ledger`);

  async function adjust() {
    const amount = await promptText({ title: 'Adjustment (Tk)', message: 'Positive adds to the doctor’s next payout (bonus); start with “-” to deduct.', placeholder: 'e.g. 200 or -150', confirm: 'Next', required: true });
    if (!amount) return;
    const neg = amount.trim().startsWith('-');
    const poisha = tkToPoisha(amount.trim().replace(/^[-+]/, ''));
    if (!poisha) return toast('Enter an amount in Taka, e.g. 200 or -150', 'bad');
    const note = await promptText({ title: 'Reason', message: 'Shown to the doctor on their earnings page.', placeholder: 'e.g. Night-shift bonus', confirm: 'Add adjustment', required: true });
    if (!note) return;
    try {
      await api.post(`/admin/doctors/${id}/ledger/adjust`, { amountPoisha: neg ? -poisha : poisha, note });
      toast('Adjustment added');
      invalidate(`/admin/doctors/${id}`);
      invalidate('/admin/payouts');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  const head = (
    <div className="row between">
      <span><strong>{doctor.name}</strong><span className="muted small" style={{ display: 'block' }}>{doctor.specialty}{data ? `, keeps ${100 - data.commissionPct}% of each fee` : ''}</span></span>
      <button type="button" className="btn small" onClick={() => void adjust()}>Adjust</button>
    </div>
  );
  if (!data) return <div className="stack">{head}{error ? <p className="error">{error.message}</p> : <SkeletonList rows={3} />}</div>;
  return (
    <div className="stack">
      {head}
      <div className="stats">
        <StatTile label="Earned this month" value={formatTk(data.earnedMonthPoisha)} hint={plural(data.sessionsMonth, 'visit')} />
        <StatTile label="Not yet in a payout" value={formatTk(data.unpaidPoisha)} />
        <StatTile label="Drafted, unpaid" value={formatTk(data.pendingPayoutPoisha)} tone={data.pendingPayoutPoisha ? 'warn' : undefined} />
      </div>
      <p className="group-label">Activity</p>
      {data.entries.length ? (
        <div className="group cv">
          {data.entries.map((e) => (
            <div key={e.id}>
              <span className="cell-main">
                <strong>{ENTRY[e.type]}</strong>
                <span className="cell-sub">{fmtDay(e.createdAt)}{e.note ? `, ${e.note}` : ''}</span>
              </span>
              <span className="cell-end mono" style={{ color: e.amountPoisha < 0 ? 'var(--danger)' : undefined }}>
                {e.amountPoisha < 0 ? '−' : '+'}{formatTk(Math.abs(e.amountPoisha))}
              </span>
            </div>
          ))}
        </div>
      ) : <p className="muted small">No activity yet.</p>}
    </div>
  );
}
