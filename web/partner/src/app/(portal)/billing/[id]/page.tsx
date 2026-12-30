'use client';

import { fmtDay, formatTk, printPage, say, SkeletonList, useLang } from '@albarakah/ui';
import { useParams } from 'next/navigation';
import { BackLink } from '@/components/BackLink';
import { useMe } from '@/components/PortalShell';
import { monthName } from '@/components/MonthPicker';
import { useGet } from '@/lib/api';
import { brandName } from '@/lib/brand';
import type { Invoice } from '../page';

interface Bill extends Invoice {
  createdAt: string;
  organization: { name: string; displayName: string; code: string; contactName: string | null; contactEmail: string | null; contactPhone: string | null };
  visits: { id: string; code: string; createdAt: string; patientName: string | null; memberId: string | null; areaLabel: string; feePoisha: number; callSeconds: number; doctor: string | null }[];
}

/** One month's bill, a line for every visit, laid out to print. */
export default function BillPage() {
  useLang();
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const { data: b, error } = useGet<Bill>(`/partner/billing/${id}`, { staleMs: 60_000 });
  if (error) return <div className="page stack"><BackLink href="/billing">{say('Billing')}</BackLink><p className="error">{say(error.message)}</p></div>;
  if (!b) return <div className="page stack"><BackLink href="/billing">{say('Billing')}</BackLink><SkeletonList rows={6} /></div>;
  return (
    <div className="page stack">
      <div className="row between no-print">
        <BackLink href="/billing">{say('Billing')}</BackLink>
        <button type="button" className="btn primary small brand-btn" onClick={() => printPage()}>{say('Print bill')}</button>
      </div>
      <h1 className="sr-only">{say`Bill for ${monthName(b.month)}`}</h1>
      <article className="rx-sheet bill">
        <header className="rx-head">
          <span className="grow"><strong>BarakaBari</strong><small>{say('Doctor visits, monthly bill')}</small></span>
          <span className="rx-code"><small>{say('Bill no.')}</small><b className="mono">{b.number}</b></span>
        </header>
        <div className="rx-meta">
          <div><small>{say('Billed to')}</small><b>{b.organization.displayName || b.organization.name || brandName(me.org)}</b><span>{b.organization.contactName}</span></div>
          <div><small>{say('Month')}</small><b>{monthName(b.month)}</b><span>{say`Issued ${fmtDay(b.createdAt)}`}</span></div>
          <div><small>{b.status === 'PAID' ? say('Paid') : say('Pay by')}</small><b>{fmtDay(b.status === 'PAID' && b.paidAt ? b.paidAt : b.dueAt)}</b><span>{b.status === 'PAID' ? [b.method, b.reference].filter(Boolean).join(', ') : say('Not paid yet')}</span></div>
          {b.status === 'PAID' ? <span className="bill-stamp" aria-hidden="true">{say('Paid')}</span> : null}
        </div>
        <div className="bill-scroll">
          <table>
            <thead><tr><th>{say('Date')}</th><th>{say(me.org.patientNoun || 'Patient')}</th><th>{say('Doctor')}</th><th>{say('Ref')}</th><th className="num">{say('Fee')}</th></tr></thead>
            <tbody>
              {b.visits.map((v) => (
                <tr key={v.id}>
                  <td>{fmtDay(v.createdAt)}</td>
                  <td>{v.patientName}{v.memberId ? <small> {v.memberId}</small> : null}</td>
                  <td>{v.doctor}</td>
                  <td className="mono">{v.code}</td>
                  <td className="num">{formatTk(v.feePoisha)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>{say`${b.sessions} visit${b.sessions === 1 ? '' : 's'}`}</td><td className="num"><b>{formatTk(b.amountPoisha)}</b></td></tr></tfoot>
          </table>
        </div>
      </article>
    </div>
  );
}
