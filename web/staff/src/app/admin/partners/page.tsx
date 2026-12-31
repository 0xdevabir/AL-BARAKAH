'use client';

import { formatTk } from '@albarakah/domain';
import { BarList, confirmAction, EmptyState, fmtDay, fmtTime, Icon, invalidate, KioskCode, type KioskIssued, LargeTitle, Link, Segmented, Sheet, SkeletonList, StatTile, statusLabel, statusTone, toast, plural, useFlip } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import { dhakaMonth, monthName, MonthStep } from '@/components/MonthStep';
import { api, useGet } from '@/lib/api';
import { downloadCsv, message, poishaToTk } from '@/lib/app';
import { type PartnerOrg, partnerPortalUrl } from '@/lib/partner';

type Org = PartnerOrg;
interface OrgRow extends Org { kiosks: number; thisMonth: { sessions: number; amountPoisha: number } }
interface Member { id: string; name: string; phone: string; isActive: boolean; createdAt: string; partnerRole: 'OWNER' | 'DESK' | 'KIOSK'; signedIn?: boolean; lastSeenAt?: string | null; codeOpen?: boolean }
interface OrgDetail extends Org { kiosks: Member[] }
const ROLE = { OWNER: 'Admin', DESK: 'Desk staff', KIOSK: 'Kiosk' } as const;
interface Billing {
  organization: Org; month: string; previousMonth: string;
  totals: { requests: number; completed: number; noShow: number; cancelled: number; amountPoisha: number; uniqueStudents: number };
  byArea: { label: string; sessions: number }[];
  sessions: {
    id: string; code: string; status: string; createdAt: string; acceptedAt: string | null; feePoisha: number; areaLabel: string;
    patientName: string | null; memberId: string | null; doctor: string | null;
  }[];
}


function OrgHead({ o }: { o: Org }) {
  return (
    <div className="pt-head" style={{ '--pv-p': o.primaryColor, '--pv-a': o.accentColor } as React.CSSProperties}>
      <span className="pt-head-logo">{o.logoUrl ? <img src={o.logoUrl} alt="" /> : (o.displayName || o.name).slice(0, 1)}</span>
      <span className="grow" style={{ minWidth: 0 }}>
        <strong>{o.displayName || o.name}</strong>
        <small>{o.tagline || o.name}</small>
      </span>
      {!o.isActive ? <span className="chip warn">Paused</span> : null}
    </div>
  );
}

/**
 * Partners such as a university medical centre. Their admins run their own portal, team and kiosks; patients are sent
 * to the live doctors from it without paying; each completed session goes on the partner's monthly bill.
 */
export default function PartnersPage() {
  const { data, pending, error } = useGet<OrgRow[]>('/admin/organizations', { pollMs: 120_000 });
  const { data: pub } = useGet<{ instantConsultFeePoisha?: number }>('/settings/public', { staleMs: 600_000 });
  const [open, setOpen] = useState<string | null>(null);
  // Back from the editor: reopen the partner that was just saved.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open');
    if (id) setOpen(id);
  }, []);
  const flip = useFlip<HTMLDivElement>();
  const total = (data ?? []).reduce((s, o) => s + o.thisMonth.amountPoisha, 0);
  const sessions = (data ?? []).reduce((s, o) => s + o.thisMonth.sessions, 0);

  return (
    <>
      <LargeTitle sub="Medical centres with their own branded doctor desk" action={<Link href="/admin/partners/new" className="btn primary small">Add partner</Link>}>
        Partners
      </LargeTitle>
      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending ? <SkeletonList rows={3} /> : null}
      {data?.length ? (
        <div className="stats" style={{ marginBottom: 12 }}>
          <StatTile label="Partners" value={data.filter((o) => o.isActive).length} hint={plural(data.reduce((s, o) => s + o.kiosks, 0), 'team member')} />
          <StatTile label="Visits this month" value={sessions} />
          <StatTile label="To bill this month" value={formatTk(total)} />
        </div>
      ) : null}
      {data && !data.length ? (
        <EmptyState icon="building" title="No partners yet" action={<Link href="/admin/partners/new" className="btn primary">Add the first partner</Link>}>
          Add a university or company medical centre, brand its portal, then add its team.
        </EmptyState>
      ) : null}
      {data?.length ? (
        <div ref={flip} className="group flip pairs">
          {data.map((o) => (
            <button key={o.id} data-k={o.id} type="button" className="chev" onClick={() => setOpen(o.id)}>
              <span className="cell-icon pt-logo" style={{ background: o.primaryColor }}>{o.logoUrl ? <img src={o.logoUrl} alt="" /> : (o.displayName || o.name).slice(0, 1)}</span>
              <span className="cell-main">
                <strong>{o.displayName || o.name} <span className="muted small mono">{o.code}</span></strong>
                <span className="cell-sub">
                  {plural(o.kiosks, 'member')}, {formatTk(o.ratePoisha ?? pub?.instantConsultFeePoisha ?? 0)} a visit{o.ratePoisha === null ? ' (standard fee)' : ''}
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

      <Sheet open={!!open} onClose={() => setOpen(null)} title="Partner">
        {open ? <OrgView id={open} row={data?.find((o) => o.id === open)} /> : null}
      </Sheet>
    </>
  );
}

function OrgView({ id, row }: { id: string; row?: Org }) {
  const team = useFlip<HTMLDivElement>();
  const [issued, setIssued] = useState<(KioskIssued & { seen: string | null }) | null>(null);
  // While a kiosk's code is on screen, look for the device that used it.
  const { data: o, error } = useGet<OrgDetail>(`/admin/organizations/${id}`, issued ? { pollMs: 2500 } : undefined);
  const [month, setMonth] = useState(dhakaMonth);
  const { data: bill, pending, stale } = useGet<Billing>(`/admin/organizations/${id}/billing?month=${month}`, { keep: true });
  const [kiosk, setKiosk] = useState({ phone: '', name: '', partnerRole: 'OWNER' as 'OWNER' | 'DESK' | 'KIOSK' });
  const [busy, setBusy] = useState(false);
  const current = month === dhakaMonth();

  async function addKiosk(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (kiosk.partnerRole === 'KIOSK') {
        setIssued({ ...(await api.post<KioskIssued>(`/admin/organizations/${id}/kiosk-devices`, { name: kiosk.name })), seen: null });
        setKiosk({ phone: '', name: '', partnerRole: 'OWNER' });
        return invalidate('/admin/organizations');
      }
      await api.post(`/admin/organizations/${id}/kiosks`, kiosk);
      toast(`Added. They sign in at ${partnerPortalUrl(o?.slug ?? '').replace(/^https?:\/\//, '')} with this phone.`);
      setKiosk({ phone: '', name: '', partnerRole: 'OWNER' });
      invalidate('/admin/organizations');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function kioskCode(k: { id: string; lastSeenAt?: string | null }) {
    try {
      setIssued({ ...(await api.post<KioskIssued>(`/admin/organizations/${id}/kiosk-devices/${k.id}/code`, {})), seen: k.lastSeenAt ?? null });
      invalidate('/admin/organizations');
    } catch (err) {
      toast(message(err), 'bad');
    }
  }

  async function removeKiosk(k: OrgDetail['kiosks'][number]) {
    if (!(await confirmAction({ title: `Remove ${k.name}?`, message: k.partnerRole === 'KIOSK' ? 'The device is signed out. Past sessions stay on the bill.' : 'They are signed out of the partner portal and become an ordinary patient account. Past sessions stay on the bill.', confirm: 'Remove', destructive: true }))) return;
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
      ['Date', 'Time', 'Code', 'Patient', 'Member ID', 'Problem', 'Doctor', 'Status', 'Billed (Tk)'],
      ...bill.sessions.map((s) => [
        fmtDay(s.createdAt), fmtTime(s.createdAt), s.code, s.patientName ?? '', s.memberId ?? '', s.areaLabel, s.doctor ?? '', statusLabel(s.status),
        s.status === 'COMPLETED' ? poishaToTk(s.feePoisha) : '0',
      ]),
      [],
      ['', '', '', '', '', '', '', 'Total', poishaToTk(bill.totals.amountPoisha)],
    ]);
  }

  if (!o) return <div className="stack">{row ? <OrgHead o={row} /> : null}{error ? <p className="error">{error.message}</p> : <SkeletonList rows={3} />}</div>;
  const shown = o.kiosks.find((k) => k.id === issued?.kiosk.id);
  if (issued) {
    return (
      <div className="stack">
        <strong>Sign in {issued.kiosk.name} at {o.displayName || o.name}</strong>
        <KioskCode
          issued={issued} paired={!!shown?.signedIn && !shown.codeOpen && shown.lastSeenAt !== issued.seen}
          onNew={() => void kioskCode({ id: issued.kiosk.id, lastSeenAt: shown?.lastSeenAt ?? issued.seen })} onDone={() => setIssued(null)}
        />
        <button type="button" className="btn block" onClick={() => setIssued(null)}>Back to the partner</button>
      </div>
    );
  }
  return (
    <div className="stack">
      <OrgHead o={o} />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <Link href={`/admin/partners/${o.id}`} className="btn small primary">Edit branding &amp; settings</Link>
        <a href={partnerPortalUrl(o.slug)} target="_blank" rel="noreferrer" className="btn small">Open portal <Icon name="open" size={15} /></a>
      </div>
      <p className="muted small" style={{ margin: 0 }}>{[o.contactName, o.contactPhone, o.contactEmail].filter(Boolean).join(', ') || 'No contact saved'}</p>

      <p className="group-label">Team</p>
      <div ref={team} className="group flip">
        {o.kiosks.map((k) => (
          <div key={k.id} data-k={k.id}>
            <span className="cell-main">
              <strong>{k.name} <span className={`chip ${k.partnerRole === 'OWNER' ? 'live' : 'off'}`}>{ROLE[k.partnerRole]}</span></strong>
              <span className="cell-sub">{k.partnerRole === 'KIOSK' ? (k.signedIn ? 'Signed in on a device' : 'Not signed in') : k.phone}{k.isActive ? '' : ', account blocked'}</span>
            </span>
            {k.partnerRole === 'KIOSK' ? <button type="button" className="btn small" onClick={() => void kioskCode(k)}>Get code</button> : null}
            <button type="button" className="btn small ghost" onClick={() => void removeKiosk(k)}>Remove</button>
          </div>
        ))}
        {!o.kiosks.length ? <div><span className="muted small">Nobody yet. Add the centre&rsquo;s admin first: they can add other admins, desk staff and kiosks themselves.</span></div> : null}
      </div>
      <form className="form-grid two" onSubmit={(e) => void addKiosk(e)}>
        <div className="field span">Add
          <Segmented label="Kind of account" value={kiosk.partnerRole} onChange={(v) => setKiosk({ ...kiosk, partnerRole: v })} options={[{ value: 'OWNER', label: 'Admin' }, { value: 'DESK', label: 'Desk staff' }, { value: 'KIOSK', label: 'Kiosk' }]} />
          <small className="muted">{kiosk.partnerRole === 'OWNER' ? 'Runs the centre’s portal: team, kiosks, settings, reports and bills.' : kiosk.partnerRole === 'DESK' ? 'Sends patients and looks up their records.' : 'A shared device patients use themselves. It signs in with a code, not a phone.'}</small>
        </div>
        {kiosk.partnerRole === 'KIOSK' ? null : <label className="field">Phone<input className="input" inputMode="tel" required placeholder="01XXXXXXXXX" value={kiosk.phone} onChange={(e) => setKiosk({ ...kiosk, phone: e.target.value })} /></label>}
        <label className={`field${kiosk.partnerRole === 'KIOSK' ? ' span' : ''}`}>Name<input className="input" required minLength={2} maxLength={40} placeholder={kiosk.partnerRole === 'KIOSK' ? 'Reception tablet' : 'Dr. Rahim (centre head)'} value={kiosk.name} onChange={(e) => setKiosk({ ...kiosk, name: e.target.value })} /></label>
        <button className="btn block span" disabled={busy}>{busy ? 'Adding…' : kiosk.partnerRole === 'KIOSK' ? 'Get its sign-in code' : 'Add to team'}</button>
      </form>

      <div className="row between">
        <p className="group-label" style={{ margin: 0 }}>Bill</p>
        <MonthStep month={month} onChange={setMonth} />
      </div>
      {pending && !bill ? <SkeletonList rows={2} /> : null}
      {bill ? (
        <div className={`stack fades${stale ? ' stale' : ''}`}>
          <div className="stats">
            <StatTile label={current ? 'Owed so far' : 'Amount due'} value={formatTk(bill.totals.amountPoisha)} hint={`${plural(bill.totals.completed, 'visit')} completed`} />
            <StatTile label="Patients" value={bill.totals.uniqueStudents} hint={plural(bill.totals.requests, 'request')} />
            <StatTile label="Not billed" value={bill.totals.noShow + bill.totals.cancelled} hint={`${bill.totals.noShow} no-show, ${bill.totals.cancelled} cancelled`} />
          </div>
          {bill.byArea.length ? <BarList items={bill.byArea.map((a) => ({ label: a.label, value: a.sessions }))} /> : null}
          {bill.sessions.length ? (
            <>
              <div className="group cv">
                {bill.sessions.map((s) => (
                  <div key={s.id}>
                    <span className="cell-main">
                      <strong>{s.patientName ?? 'Patient'}{s.memberId ? <span className="muted small">, {s.memberId}</span> : null}</strong>
                      <span className="cell-sub">{fmtDay(s.createdAt)} {fmtTime(s.createdAt)}, {s.areaLabel}{s.doctor ? `, ${s.doctor}` : ''}, <span className="mono">{s.code}</span></span>
                    </span>
                    <span className="cell-end">
                      <span className={`chip ${statusTone(s.status)}`}>{statusLabel(s.status)}</span>
                      <span className="small mono">{s.status === 'COMPLETED' ? formatTk(s.feePoisha) : 'Not billed'}</span>
                    </span>
                  </div>
                ))}
              </div>
              <button type="button" className="btn block" disabled={stale} onClick={exportBill}>Download this bill</button>
            </>
          ) : <p className="muted small">No visits in {monthName(bill.month)}.</p>}
        </div>
      ) : null}
    </div>
  );
}
