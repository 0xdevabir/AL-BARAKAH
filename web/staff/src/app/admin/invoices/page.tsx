'use client';

import { formatTk } from '@albarakah/domain';
import { confirmAction, EmptyState, fmtDay, invalidate, LargeTitle, promptText, Sheet, SkeletonList, StatTile, toast } from '@albarakah/ui';
import { useState } from 'react';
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

const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const late = (i: Invoice) => i.status === 'PENDING' && new Date(i.dueAt).getTime() < Date.now();

/** What each medical centre owes: one bill a month for the doctor visits that were completed there. */
export default function InvoicesPage() {
  const { data, pending, error } = useGet<All>('/admin/partner-invoices', { pollMs: 120_000 });
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const overdue = data?.invoices.filter(late) ?? [];

  async function draft() {
    if (!(await confirmAction({ title: 'Make last month’s bills now?', message: 'Every completed visit that is not on a bill yet goes on its centre’s bill, and the centre is told.', confirm: 'Make bills' }))) return;
    setBusy(true);
    try {
      const r = await api.post<{ month: string; drafted: number }>('/admin/partner-invoices/draft', {});
      toast(r.drafted ? `${r.drafted} bill${r.drafted === 1 ? '' : 's'} made for ${monthName(r.month)}` : `Nothing new to bill for ${monthName(r.month)}`);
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
      <LargeTitle sub="Each centre is billed once a month for the visits its students completed">Partner bills</LargeTitle>
      <div className="row" style={{ marginBottom: 12, gap: 6, justifyContent: 'flex-end' }}>
        {data?.invoices.length ? <button type="button" className="btn small" onClick={exportCsv}>CSV</button> : null}
        <button type="button" className="btn primary small" disabled={busy} onClick={() => void draft()}>{busy ? 'Making…' : 'Make last month’s bills'}</button>
      </div>
      {error ? <p className="error">{error.message}</p> : null}
      {pending && !data ? <SkeletonList rows={4} /> : null}
      {data ? (
        <>
          <div className="stats" style={{ marginBottom: 12 }}>
            <StatTile label="To collect" value={formatTk(data.totals.duePoisha)} tone={data.totals.duePoisha ? 'warn' : undefined} hint={`${data.invoices.filter((i) => i.status === 'PENDING').length} bills`} />
            <StatTile label="Overdue" value={formatTk(overdue.reduce((s, i) => s + i.amountPoisha, 0))} tone={overdue.length ? 'bad' : undefined} hint={`${overdue.length} bill${overdue.length === 1 ? '' : 's'}`} />
            <StatTile label="Collected" value={formatTk(data.totals.paidPoisha)} tone="ok" />
          </div>
          {!data.invoices.length ? (
            <EmptyState icon="receipt" title="No bills yet">Bills are made automatically a few hours after each month ends.</EmptyState>
          ) : (
            <div className="group cv">
              {data.invoices.map((i) => (
                <div key={i.id}>
                  <button type="button" className="cell-main" style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }} onClick={() => setOpen(i.id)}>
                    <strong>{i.organization.name}</strong>
                    <span className="cell-sub" style={{ whiteSpace: 'normal' }}>
                      {monthName(i.month)} · {i.sessions} visit{i.sessions === 1 ? '' : 's'} · {i.status === 'PAID'
                        ? `paid ${i.paidAt ? fmtDay(i.paidAt) : ''}${i.method ? ` by ${i.method}` : ''}${i.reference ? ` (${i.reference})` : ''}`
                        : <span style={late(i) ? { color: 'var(--danger)' } : undefined}>{late(i) ? 'was due' : 'due'} {fmtDay(i.dueAt)}</span>}
                    </span>
                  </button>
                  <span className="cell-end">
                    <strong className="mono">{formatTk(i.amountPoisha)}</strong>
                    {i.status === 'PAID' ? <span className="chip ok">Paid</span> : <button type="button" className="btn primary small" onClick={() => void paid(i)}>Mark paid</button>}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : null}
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Bill">{open ? <Bill id={open} /> : null}</Sheet>
    </>
  );
}

function Bill({ id }: { id: string }) {
  const { data: b, error } = useGet<One>(`/admin/partner-invoices/${id}`);
  if (error) return <p className="error">{error.message}</p>;
  if (!b) return <SkeletonList rows={4} />;
  const { contactName, contactPhone, contactEmail } = b.organization;
  return (
    <div className="stack">
      <div className="row between">
        <span><strong>{b.organization.name}</strong><span className="muted small" style={{ display: 'block' }}>{b.number} · {monthName(b.month)}</span></span>
        <strong className="mono">{formatTk(b.amountPoisha)}</strong>
      </div>
      {contactName || contactPhone || contactEmail ? (
        <p className="muted small" style={{ margin: 0 }}>
          {contactName} {contactPhone ? <a href={`tel:${contactPhone}`}>{contactPhone}</a> : null} {contactEmail ? <a href={`mailto:${contactEmail}`}>{contactEmail}</a> : null}
        </p>
      ) : null}
      <div className="group">
        {b.visits.map((v) => (
          <div key={v.id}>
            <span className="cell-main"><strong>{v.patientName ?? 'Patient'}</strong><span className="cell-sub">{fmtDay(v.createdAt)} · {v.areaLabel}{v.doctor ? ` · ${v.doctor}` : ''} · {v.code}</span></span>
            <span className="cell-end mono">{formatTk(v.feePoisha)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
