'use client';

import { formatTk } from '@albarakah/domain';
import { BarList, confirmAction, EmptyState, fmtDay, fmtTime, invalidate, LargeTitle, Sheet, SkeletonList, StatTile, statusLabel, statusTone, Switch, toast } from '@albarakah/ui';
import { useState } from 'react';
import { api, useGet } from '@/lib/api';
import { downloadCsv, message, poishaToTk, tkToPoisha } from '@/lib/app';

interface Org {
  id: string; name: string; code: string; contactName: string; contactEmail: string; contactPhone: string;
  ratePoisha: number | null; isActive: boolean; createdAt: string;
}
interface OrgRow extends Org { kiosks: number; thisMonth: { sessions: number; amountPoisha: number } }
interface OrgDetail extends Org { kiosks: { id: string; name: string; phone: string; isActive: boolean; createdAt: string }[] }
interface Billing {
  organization: Org; month: string; previousMonth: string;
  totals: { requests: number; completed: number; noShow: number; cancelled: number; amountPoisha: number; uniqueStudents: number };
  byArea: { label: string; sessions: number }[];
  sessions: {
    id: string; code: string; status: string; createdAt: string; acceptedAt: string | null; feePoisha: number; areaLabel: string;
    patientName: string | null; memberId: string | null; doctor: string | null;
  }[];
}

const dhakaMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/**
 * Partners such as a university medical centre. Their kiosks (always-signed-in desk accounts) send students
 * to the live doctors without paying; each completed session goes on the partner's monthly bill.
 */
export default function PartnersPage() {
  const { data, pending, error } = useGet<OrgRow[]>('/admin/organizations', { pollMs: 120_000 });
  const { data: pub } = useGet<{ instantConsultFeePoisha?: number }>('/settings/public', { staleMs: 600_000 });
  const [edit, setEdit] = useState<Org | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const total = (data ?? []).reduce((s, o) => s + o.thisMonth.amountPoisha, 0);
  const sessions = (data ?? []).reduce((s, o) => s + o.thisMonth.sessions, 0);

  return (
    <>
      <LargeTitle sub="Medical centres whose kiosks book on account" action={<button type="button" className="btn primary small" onClick={() => setEdit('new')}>Add partner</button>}>
        Partners
      </LargeTitle>
      {error ? <p className="error">{error.message}</p> : null}
      {pending ? <SkeletonList rows={3} /> : null}
      {data?.length ? (
        <div className="stats" style={{ marginBottom: 12 }}>
          <StatTile label="Partners" value={data.filter((o) => o.isActive).length} hint={`${data.reduce((s, o) => s + o.kiosks, 0)} kiosks`} />
          <StatTile label="Sessions this month" value={sessions} />
          <StatTile label="To bill this month" value={formatTk(total)} />
        </div>
      ) : null}
      {data && !data.length ? (
        <EmptyState icon="🏫" title="No partners yet" action={<button type="button" className="btn primary" onClick={() => setEdit('new')}>Add the first partner</button>}>
          Add a university or company medical centre, then turn a phone number into its kiosk.
        </EmptyState>
      ) : null}
      {data?.length ? (
        <div className="group">
          {data.map((o) => (
            <button key={o.id} type="button" className="chev" onClick={() => setOpen(o.id)}>
              <span className="cell-icon">🏫</span>
              <span className="cell-main">
                <strong>{o.name} <span className="muted small mono">{o.code}</span></strong>
                <span className="cell-sub">
                  {o.kiosks} kiosk{o.kiosks === 1 ? '' : 's'} · {formatTk(o.ratePoisha ?? pub?.instantConsultFeePoisha ?? 0)} a session{o.ratePoisha === null ? ' (standard fee)' : ''}
                </span>
              </span>
              <span className="cell-end">
                {!o.isActive ? <span className="chip warn">Paused</span> : null}
                <span className="small">{o.thisMonth.sessions} this month</span>
                <strong className="small mono">{formatTk(o.thisMonth.amountPoisha)}</strong>
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'Add partner' : 'Edit partner'}>
        {edit ? <OrgForm key={edit === 'new' ? 'new' : edit.id} org={edit === 'new' ? null : edit} standardFee={pub?.instantConsultFeePoisha} onDone={() => setEdit(null)} /> : null}
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Partner">
        {open ? <OrgView id={open} onEdit={(o) => { setOpen(null); setEdit(o); }} /> : null}
      </Sheet>
    </>
  );
}

function OrgForm({ org, standardFee, onDone }: { org: Org | null; standardFee?: number; onDone: () => void }) {
  const [f, setF] = useState({
    name: org?.name ?? '', code: org?.code ?? '', contactName: org?.contactName ?? '', contactEmail: org?.contactEmail ?? '', contactPhone: org?.contactPhone ?? '',
    rate: org?.ratePoisha != null ? poishaToTk(org.ratePoisha) : '', isActive: org?.isActive ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const ratePoisha = f.rate.trim() ? tkToPoisha(f.rate) : null;
    if (f.rate.trim() && ratePoisha === null) return toast('Enter the rate in Taka, e.g. 150', 'bad');
    setBusy(true);
    try {
      const body = { name: f.name, code: f.code, contactName: f.contactName, contactEmail: f.contactEmail, contactPhone: f.contactPhone, ratePoisha, isActive: f.isActive };
      if (org) await api.patch(`/admin/organizations/${org.id}`, body);
      else await api.post('/admin/organizations', body);
      toast(org ? 'Partner saved' : 'Partner added — now add a kiosk');
      invalidate('/admin/organizations');
      onDone();
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-grid two" onSubmit={(e) => void save(e)}>
      <label className="field span">Name<input className="input" required minLength={2} placeholder="Daffodil International University Medical Centre" value={f.name} onChange={set('name')} /></label>
      <label className="field">Short code<input className="input mono" required pattern="[A-Za-z0-9\-]{2,12}" placeholder="DIU" value={f.code} onChange={set('code')} /></label>
      <label className="field">Rate per session (Tk)
        <input className="input" inputMode="decimal" placeholder={standardFee ? `Standard: ${poishaToTk(standardFee)}` : 'Standard fee'} value={f.rate} onChange={set('rate')} />
      </label>
      <label className="field">Contact person<input className="input" value={f.contactName} onChange={set('contactName')} /></label>
      <label className="field">Contact phone<input className="input" inputMode="tel" placeholder="01XXXXXXXXX" value={f.contactPhone} onChange={set('contactPhone')} /></label>
      <label className="field span">Billing email<input className="input" type="email" value={f.contactEmail} onChange={set('contactEmail')} /></label>
      <div className="group span">
        <div><span className="grow">Active<span className="muted small" style={{ display: 'block' }}>Paused partners&rsquo; kiosks cannot send new patients</span></span><Switch label="Active" checked={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} /></div>
      </div>
      <button className="btn primary block span" disabled={busy}>{busy ? 'Saving…' : org ? 'Save changes' : 'Add partner'}</button>
    </form>
  );
}

function OrgView({ id, onEdit }: { id: string; onEdit: (o: Org) => void }) {
  const { data: o } = useGet<OrgDetail>(`/admin/organizations/${id}`);
  const [month, setMonth] = useState(dhakaMonth);
  const { data: bill, pending } = useGet<Billing>(`/admin/organizations/${id}/billing?month=${month}`);
  const [kiosk, setKiosk] = useState({ phone: '', name: '' });
  const [busy, setBusy] = useState(false);
  const current = month === dhakaMonth();

  async function addKiosk(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/admin/organizations/${id}/kiosks`, kiosk);
      toast('Kiosk added. Sign in on the desk device with this phone number.');
      setKiosk({ phone: '', name: '' });
      invalidate('/admin/organizations');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function removeKiosk(k: OrgDetail['kiosks'][number]) {
    if (!(await confirmAction({ title: `Remove ${k.name}?`, message: 'The desk is signed out and becomes an ordinary patient account. Past sessions stay on the bill.', confirm: 'Remove', destructive: true }))) return;
    try {
      await api.del(`/admin/organizations/${id}/kiosks/${k.id}`);
      invalidate('/admin/organizations');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  function exportBill() {
    if (!bill || !o) return;
    downloadCsv(`${o.code}-${bill.month}`, [
      ['Date', 'Time', 'Code', 'Student', 'Student ID', 'Problem', 'Doctor', 'Status', 'Billed (Tk)'],
      ...bill.sessions.map((s) => [
        fmtDay(s.createdAt), fmtTime(s.createdAt), s.code, s.patientName ?? '', s.memberId ?? '', s.areaLabel, s.doctor ?? '', statusLabel(s.status),
        s.status === 'COMPLETED' ? poishaToTk(s.feePoisha) : '0',
      ]),
      [],
      ['', '', '', '', '', '', '', 'Total', poishaToTk(bill.totals.amountPoisha)],
    ]);
  }

  if (!o) return <SkeletonList rows={3} />;
  return (
    <div className="stack">
      <div className="row between">
        <span>
          <strong>{o.name}</strong> <span className="muted small mono">{o.code}</span>
          <span className="muted small" style={{ display: 'block' }}>{[o.contactName, o.contactPhone, o.contactEmail].filter(Boolean).join(' · ') || 'No contact saved'}</span>
        </span>
        <button type="button" className="btn small" onClick={() => onEdit(o)}>Edit</button>
      </div>

      <p className="group-label">Kiosks</p>
      <div className="group">
        {o.kiosks.map((k) => (
          <div key={k.id}>
            <span className="cell-main">
              <strong>{k.name}</strong>
              <span className="cell-sub mono">{k.phone}{k.isActive ? '' : ' · account blocked'}</span>
            </span>
            <button type="button" className="btn small ghost" onClick={() => void removeKiosk(k)}>Remove</button>
          </div>
        ))}
        {!o.kiosks.length ? <div><span className="muted small">No kiosk yet. Add the desk&rsquo;s phone number below, then sign in with it in the Al-Barakah app on the desk device.</span></div> : null}
      </div>
      <form className="form-grid two" onSubmit={(e) => void addKiosk(e)}>
        <label className="field">Desk phone<input className="input" inputMode="tel" required placeholder="01XXXXXXXXX" value={kiosk.phone} onChange={(e) => setKiosk({ ...kiosk, phone: e.target.value })} /></label>
        <label className="field">Desk name<input className="input" required minLength={2} placeholder="Main campus desk" value={kiosk.name} onChange={(e) => setKiosk({ ...kiosk, name: e.target.value })} /></label>
        <button className="btn block span" disabled={busy}>{busy ? 'Adding…' : 'Add kiosk'}</button>
      </form>

      <div className="row between">
        <p className="group-label" style={{ margin: 0 }}>Bill</p>
        <span className="row" style={{ gap: 6 }}>
          <button type="button" className="btn small" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m, -1))}>‹</button>
          <strong className="small">{monthName(month)}</strong>
          <button type="button" className="btn small" aria-label="Next month" disabled={current} onClick={() => setMonth((m) => shiftMonth(m, 1))}>›</button>
        </span>
      </div>
      {pending && !bill ? <SkeletonList rows={2} /> : null}
      {bill ? (
        <>
          <div className="stats">
            <StatTile label={current ? 'Owed so far' : 'Amount due'} value={formatTk(bill.totals.amountPoisha)} hint={`${bill.totals.completed} completed session${bill.totals.completed === 1 ? '' : 's'}`} />
            <StatTile label="Students seen" value={bill.totals.uniqueStudents} hint={`${bill.totals.requests} requests`} />
            <StatTile label="Not billed" value={bill.totals.noShow + bill.totals.cancelled} hint={`${bill.totals.noShow} no-show · ${bill.totals.cancelled} cancelled`} />
          </div>
          {bill.byArea.length ? <BarList items={bill.byArea.map((a) => ({ label: a.label, value: a.sessions }))} /> : null}
          {bill.sessions.length ? (
            <>
              <div className="group cv">
                {bill.sessions.map((s) => (
                  <div key={s.id}>
                    <span className="cell-main">
                      <strong>{s.patientName ?? 'Student'}{s.memberId ? <span className="muted small"> · {s.memberId}</span> : null}</strong>
                      <span className="cell-sub">{fmtDay(s.createdAt)} {fmtTime(s.createdAt)} · {s.areaLabel}{s.doctor ? ` · ${s.doctor}` : ''} · <span className="mono">{s.code}</span></span>
                    </span>
                    <span className="cell-end">
                      <span className={`chip ${statusTone(s.status)}`}>{statusLabel(s.status)}</span>
                      <span className="small mono">{s.status === 'COMPLETED' ? formatTk(s.feePoisha) : '—'}</span>
                    </span>
                  </div>
                ))}
              </div>
              <button type="button" className="btn block" onClick={exportBill}>Download bill (CSV)</button>
            </>
          ) : <p className="muted small">No sessions in {monthName(month)}.</p>}
        </>
      ) : null}
    </div>
  );
}
