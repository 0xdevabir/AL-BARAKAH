'use client';

import { formatTk } from '@albarakah/domain';
import { confirmAction, EmptyState, fmtDay, Icon, invalidate, LargeTitle, promptText, Sheet, SkeletonList, StatTile, toast, plural } from '@albarakah/ui';
import { useState } from 'react';
import { api, useGet } from '@/lib/api';
import { downloadCsv, message, poishaToTk, tkToPoisha } from '@/lib/app';
import type { Earnings, Payout } from '@/lib/doctor';

interface Row extends Payout { doctor: { id: string; specialty: string; name: string; phone: string } }
interface Month { month: string; payouts: Row[]; totals: { pendingPoisha: number; paidPoisha: number; unpaidPoisha: number } }
type Ledger = Earnings & { doctor: { id: string; specialty: string; name: string } };

const dhakaMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const ENTRY = { EARNING: 'Session', ADJUSTMENT: 'Adjustment', PAYOUT: 'Paid out' } as const;

/** Doctors' month-end pay: every completed session is credited at once; payouts gather a closed month's credits. */
export default function PayoutsPage() {
  const [month, setMonth] = useState(() => shiftMonth(dhakaMonth(), -1));
  const { data, pending, error } = useGet<Month>(`/admin/payouts?month=${month}`, { pollMs: 120_000 });
  const [doctor, setDoctor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const closed = month < dhakaMonth();

  async function draft() {
    if (!(await confirmAction({ title: `Draft payouts for ${monthName(month)}?`, message: 'Every doctor’s unpaid sessions and adjustments up to the end of that month are gathered into one payout each.', confirm: 'Draft payouts' }))) return;
    setBusy(true);
    try {
      const r = await api.post<{ drafted: number }>('/admin/payouts/draft', { month });
      toast(r.drafted ? `${r.drafted} payout${r.drafted === 1 ? '' : 's'} drafted` : 'Nothing new to pay for that month');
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
      <LargeTitle sub="Each completed session is credited to the doctor; pay them once the month ends">Doctor payouts</LargeTitle>
      <div className="row between" style={{ marginBottom: 12 }}>
        <span className="row" style={{ gap: 6 }}>
          <button type="button" className="btn small" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))}><Icon name="back" size={18} /></button>
          <strong>{monthName(month)}</strong>
          <button type="button" className="btn small" aria-label="Next month" disabled={!closed} onClick={() => setMonth((m) => shiftMonth(m, 1))}><Icon name="next" size={18} /></button>
        </span>
        <span className="row" style={{ gap: 6 }}>
          {data?.payouts.length ? <button type="button" className="btn small" onClick={exportCsv}>CSV</button> : null}
          <button type="button" className="btn primary small" disabled={!closed || busy} title={closed ? undefined : 'This month is still running'} onClick={() => void draft()}>
            {busy ? 'Drafting…' : 'Draft payouts'}
          </button>
        </span>
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={4} /> : null}
      {data ? (
        <>
          <div className="stats" style={{ marginBottom: 12 }}>
            <StatTile label="To pay" value={formatTk(data.totals.pendingPoisha)} tone={data.totals.pendingPoisha ? 'warn' : undefined} hint={plural(data.payouts.filter((p) => p.status === 'PENDING').length, 'doctor')} />
            <StatTile label="Paid" value={formatTk(data.totals.paidPoisha)} tone="ok" />
            <StatTile label="Not yet in a payout" value={formatTk(data.totals.unpaidPoisha)} hint="All doctors, incl. this month so far" />
          </div>
          {!data.payouts.length ? (
            <EmptyState icon="wallet" title={`No payouts for ${monthName(month)}`}>
              {closed ? 'Payouts are drafted automatically a few hours after the month ends. Tap “Draft payouts” to do it now.' : 'This month is still running.'}
            </EmptyState>
          ) : (
            <div className="group cv">
              {data.payouts.map((p) => (
                <div key={p.id}>
                  <button type="button" className="cell-main" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }} onClick={() => setDoctor(p.doctor.id)}>
                    <strong>{p.doctor.name}</strong>
                    <span className="cell-sub">
                      {p.doctor.specialty}, {p.sessions} session{p.sessions === 1 ? '' : 's'}
                      {p.status === 'PAID' ? `, paid ${p.paidAt ? fmtDay(p.paidAt) : ''}${p.method ? ` by ${p.method}` : ''}${p.reference ? ` (${p.reference})` : ''}` : ''}
                    </span>
                  </button>
                  <span className="cell-end">
                    <strong className="mono">{formatTk(p.amountPoisha)}</strong>
                    {p.status === 'PAID' ? <span className="chip ok">Paid</span> : <button type="button" className="btn primary small" onClick={() => void pay(p)}>Mark paid</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
      <Sheet open={!!doctor} onClose={() => setDoctor(null)} title="Doctor ledger">
        {doctor ? <DoctorLedger id={doctor} /> : null}
      </Sheet>
    </>
  );
}

function DoctorLedger({ id }: { id: string }) {
  const { data } = useGet<Ledger>(`/admin/doctors/${id}/ledger`);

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

  if (!data) return <SkeletonList rows={3} />;
  return (
    <div className="stack">
      <div className="row between">
        <span><strong>{data.doctor.name}</strong><span className="muted small" style={{ display: 'block' }}>{data.doctor.specialty}, keeps {100 - data.commissionPct}% of each fee</span></span>
        <button type="button" className="btn small" onClick={() => void adjust()}>Adjust</button>
      </div>
      <div className="stats">
        <StatTile label="Earned this month" value={formatTk(data.earnedMonthPoisha)} hint={`${data.sessionsMonth} sessions`} />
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
