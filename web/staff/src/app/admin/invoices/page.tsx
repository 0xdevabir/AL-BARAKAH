'use client';

import { formatTk } from '@albarakah/domain';
import { confirmAction, EmptyState, fmtDay, invalidate, LargeTitle, promptText, Sheet, SkeletonList, StatTile, toast, plural, useFlip } from '@albarakah/ui';
import { useState } from 'react';
import { monthName } from '@/components/MonthStep';
import { api, useGet } from '@/lib/api';
import { downloadCsv, message, poishaToTk } from '@/lib/app';

interface Invoice {
  id: string; number: string; month: string; sessions: number; amountPoisha: number; status: 'PENDING' | 'PAID';
  dueAt: string; paidAt: string | null; method: string | null; reference: string | null;
}
interface Row extends Invoice { organization: { id: string; name: string; contactPhone: string | null } }
interface All { invoices: Row[]; totals: { duePoisha: number; paidPoisha: number } }
interface One extends Invoice {
  organization: { name: string; contactName: string | null; contactEmail: string | null; contactPhone: string | null };
  visits: Array<{ id: string; code: string; createdAt: string; patientName: string | null; areaLabel: string; doctor: string | null; feePoisha: number }>;
}

const late = (i: Invoice) => i.status === 'PENDING' && new Date(i.dueAt).getTime() < Date.now();

/** What each medical centre owes: one bill a month for the doctor visits that were completed there. */
export default function InvoicesPage() {
  const { data, pending, error } = useGet<All>('/admin/partner-invoices', { pollMs: 120_000 });
  const [open, setOpen] = useState<Row | null>(null);
  const list = useFlip<HTMLDivElement>();
  const [busy, setBusy] = useState(false);
  const overdue = data?.invoices.filter(late) ?? [];

  async function draft() {
    if (!(await confirmAction({ title: 'Make last month’s bills now?', message: 'Every completed visit that is not on a bill yet goes on its centre’s bill, and the centre is told.', confirm: 'Make bills' }))) return;
    setBusy(true);
    try {
      const r = await api.post<{ month: string; drafted: number }>('/admin/partner-invoices/draft', {});
      toast(r.drafted ? `${plural(r.drafted, 'bill')} made for ${monthName(r.month)}` : `Nothing new to bill for ${monthName(r.month)}`);
      invalidate('/admin/partner-invoices');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function paid(i: Row) {
    const method = await promptText({ title: `${i.organization.name} paid ${formatTk(i.amountPoisha)}`, message: 'How was it paid?', placeholder: 'Bank transfer, cheque, bKash…', confirm: 'Next', required: true });
    if (!method) return;
    const reference = await promptText({ title: 'Payment reference', message: 'Bank or bKash reference (optional).', placeholder: 'e.g. 9A7XK2LQ', confirm: 'Mark paid' });
    if (reference === null) return;
    try {
      await api.post(`/admin/partner-invoices/${i.id}/pay`, { method, reference });
      toast('Marked paid');
      invalidate('/admin/partner-invoices');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  function exportCsv() {
    downloadCsv('partner-bills', [
      ['Bill', 'Centre', 'Month', 'Visits', 'Amount (Tk)', 'Status', 'Due', 'Paid on', 'Method', 'Reference'],
      ...(data?.invoices ?? []).map((i) => [i.number, i.organization.name, i.month, String(i.sessions), poishaToTk(i.amountPoisha), i.status === 'PAID' ? 'Paid' : 'Due', fmtDay(i.dueAt), i.paidAt ? fmtDay(i.paidAt) : '', i.method ?? '', i.reference ?? '']),
    ]);
  }

  return (
    <>
      <LargeTitle
        sub="Each centre is billed once a month for the visits its patients completed"
        action={
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="btn small" disabled={!data?.invoices.length} onClick={exportCsv}>Export</button>
            <button type="button" className="btn primary small" disabled={busy} onClick={() => void draft()}>{busy ? 'Making…' : 'Make bills'}</button>
          </span>
        }
      >
        Partner bills
      </LargeTitle>
      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={4} /> : null}
      {data ? (
        <>
          <div className="stats" style={{ marginBottom: 12 }}>
            <StatTile label="To collect" value={formatTk(data.totals.duePoisha)} tone={data.totals.duePoisha ? 'warn' : undefined} hint={plural(data.invoices.filter((i) => i.status === 'PENDING').length, 'bill')} />
            <StatTile label="Overdue" value={formatTk(overdue.reduce((s, i) => s + i.amountPoisha, 0))} tone={overdue.length ? 'bad' : undefined} hint={plural(overdue.length, 'bill')} />
            <StatTile label="Collected" value={formatTk(data.totals.paidPoisha)} tone="ok" />
          </div>
          {!data.invoices.length ? (
            <EmptyState icon="receipt" title="No bills yet">Bills are made automatically a few hours after each month ends.</EmptyState>
          ) : (
            <div ref={list} className="group flip pairs">
              {data.invoices.map((i) => (
                <div key={i.id} data-k={i.id}>
                  <button type="button" className="cell-main row-btn" onClick={() => setOpen(i)}>
                    <strong>{i.organization.name}</strong>
                    <span className="cell-sub" style={{ whiteSpace: 'normal' }}>
                      {monthName(i.month)}, {plural(i.sessions, 'visit')}, {i.status === 'PAID'
                        ? `paid ${i.paidAt ? fmtDay(i.paidAt) : ''}${i.method ? ` by ${i.method}` : ''}${i.reference ? ` (${i.reference})` : ''}`
                        : <span style={late(i) ? { color: 'var(--danger)' } : undefined}>{late(i) ? 'was due' : 'due'} {fmtDay(i.dueAt)}</span>}
                    </span>
                  </button>
                  <span className="cell-end">
                    <strong className="mono">{formatTk(i.amountPoisha)}</strong>
                    {i.status === 'PAID' ? <span className="chip ok swap">Paid</span> : <button type="button" className="btn primary small" onClick={() => void paid(i)}>Mark paid</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Bill">{open ? <Bill row={open} /> : null}</Sheet>
    </>
  );
}

function Bill({ row }: { row: Row }) {
  const { data: b, error } = useGet<One>(`/admin/partner-invoices/${row.id}`);
  const head = (
    <div className="row between">
      <span><strong>{row.organization.name}</strong><span className="muted small" style={{ display: 'block' }}>{row.number}, {monthName(row.month)}</span></span>
      <strong className="mono" style={{ fontSize: '1.2rem' }}>{formatTk(row.amountPoisha)}</strong>
    </div>
  );
  if (!b) return <div className="stack">{head}{error ? <p className="error">{error.message}</p> : <SkeletonList rows={4} />}</div>;
  const { contactName, contactPhone, contactEmail } = b.organization;
  return (
    <div className="stack">
      {head}
      {contactName || contactPhone || contactEmail ? (
        <p className="muted small" style={{ margin: 0 }}>
          {contactName} {contactPhone ? <a href={`tel:${contactPhone}`}>{contactPhone}</a> : null} {contactEmail ? <a href={`mailto:${contactEmail}`}>{contactEmail}</a> : null}
        </p>
      ) : null}
      <div className="group">
        {b.visits.map((v) => (
          <div key={v.id}>
            <span className="cell-main"><strong>{v.patientName ?? 'Patient'}</strong><span className="cell-sub">{fmtDay(v.createdAt)}, {v.areaLabel}{v.doctor ? `, ${v.doctor}` : ''}, {v.code}</span></span>
            <span className="cell-end mono">{formatTk(v.feePoisha)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
