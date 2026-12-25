'use client';

import { formatTk } from '@albarakah/domain';
import { fmtDay, SkeletonList } from '@albarakah/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const { data: b, error } = useGet<Bill>(`/partner/billing/${id}`, { staleMs: 60_000 });
  if (error) return <div className="page stack"><p className="error">{error.message}</p><Link href="/billing" className="btn">Back to billing</Link></div>;
  if (!b) return <div className="page"><SkeletonList rows={6} /></div>;
  return (
    <div className="page stack">
      <div className="row between no-print">
        <div className="crumbs"><Link href="/billing">‹ Billing</Link></div>
        <button type="button" className="btn primary small brand-btn" onClick={() => window.print()}>Print bill</button>
      </div>
      <article className="rx-sheet bill">
        <header className="rx-head">
          <span className="grow"><strong>BarakaBari</strong><small>Doctor visits, monthly bill</small></span>
          <span className="rx-code"><small>Bill no.</small><b className="mono">{b.number}</b></span>
        </header>
        <div className="rx-meta">
          <div><small>Billed to</small><b>{b.organization.displayName || b.organization.name || brandName(me.org)}</b><span>{b.organization.contactName}</span></div>
          <div><small>Month</small><b>{monthName(b.month)}</b><span>Issued {fmtDay(b.createdAt)}</span></div>
          <div><small>{b.status === 'PAID' ? 'Paid' : 'Pay by'}</small><b>{fmtDay(b.status === 'PAID' && b.paidAt ? b.paidAt : b.dueAt)}</b><span>{b.status === 'PAID' ? [b.method, b.reference].filter(Boolean).join(' · ') : 'Not paid yet'}</span></div>
        </div>
        <div className="bill-scroll">
          <table>
            <thead><tr><th>Date</th><th>{me.org.patientNoun || 'Patient'}</th><th>Doctor</th><th>Ref</th><th className="num">Fee</th></tr></thead>
            <tbody>
              {b.visits.map((v) => (
                <tr key={v.id}>
                  <td>{fmtDay(v.createdAt)}</td>
                  <td>{v.patientName}{v.memberId ? <small className="mono"> {v.memberId}</small> : null}</td>
                  <td>{v.doctor}</td>
                  <td className="mono">{v.code}</td>
                  <td className="num">{formatTk(v.feePoisha)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4}>{b.sessions} visit{b.sessions === 1 ? '' : 's'}</td><td className="num"><b>{formatTk(b.amountPoisha)}</b></td></tr></tfoot>
          </table>
        </div>
      </article>
    </div>
  );
}
