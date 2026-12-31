'use client';

import { formatTk } from '@albarakah/domain';
import { EmptyState, fmtDay, fmtRelative, fmtWhen, initials, LargeTitle, Link, SearchField, Sheet, SkeletonList, StatTile, statusLabel, statusTone, Stars, plural, useFlip } from '@albarakah/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Pager } from '@/components/Pager';
import { useGet } from '@/lib/api';
import { downloadCsv, poishaToTk, telLink } from '@/lib/app';

interface Row { id: string; name: string; phone: string; email: string | null; isActive: boolean; createdAt: string; orders: number; consultations: number; spentPoisha: number; lastOrderAt: string | null }
interface Detail {
  id: string; name: string; phone: string; email: string | null; createdAt: string;
  addresses: { id: string; label: string; line: string; phone: string; zone: { name: string } }[];
  orders: { id: string; code: string; status: string; totalPoisha: number; createdAt: string; type: string; rating: number | null }[];
  consultations: { id: string; code: string; status: string; startsAt: string; doctor: { user: { name: string } } | null }[];
  spentPoisha: number; deliveredOrders: number;
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<SkeletonList rows={8} />}>
      <Customers />
    </Suspense>
  );
}

function Customers() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [q, setQ] = useState(params.get('q') ?? '');
  const dq = useDeferredValue(q.trim());
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Row | null>(null);
  const list = useFlip<HTMLDivElement>();
  useEffect(() => setPage(1), [dq]);
  const { data: rows, pending, stale } = useGet<Row[]>(`/admin/customers?page=${page}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, { keep: true });

  // Search can send someone straight to one customer: ?q=<phone>&open=<id>.
  const wanted = params.get('q');
  const openId = params.get('open');
  useEffect(() => { if (wanted !== null) setQ(wanted); }, [wanted, openId]);
  useEffect(() => {
    const row = openId ? rows?.find((r) => r.id === openId) : null;
    if (!row) return;
    setOpen(row);
    router.replace(pathname, { scroll: false });
  }, [openId, rows, router, pathname]);

  return (
    <>
      <LargeTitle
        sub="Everyone who has ordered or booked"
        action={
          <button
            className="btn small"
            disabled={!rows?.length}
            onClick={() =>
              downloadCsv('customers', [
                ['Name', 'Phone', 'Email', 'Joined', 'Orders', 'Consultations', 'Spent (Tk)', 'Last order'],
                ...(rows ?? []).map((r) => [r.name, r.phone, r.email, r.createdAt.slice(0, 10), r.orders, r.consultations, poishaToTk(r.spentPoisha), r.lastOrderAt?.slice(0, 10)]),
              ])
            }
          >
            Export
          </button>
        }
      >
        Customers
      </LargeTitle>
      <div className="toolbar">
        <SearchField value={q} onChange={setQ} placeholder="Name, phone or email" />
      </div>
      {pending ? <SkeletonList rows={8} /> : null}
      {rows && !rows.length ? <EmptyState icon="users" title="No customers found">{dq ? 'Try a different name, phone or email.' : 'People appear here once they sign up.'}</EmptyState> : null}
      {rows?.length ? (
        <div ref={list} className={`group flip pairs${stale ? ' stale' : ''}`}>
          {rows.map((c) => (
            <button key={c.id} data-k={c.id} className="chev" onClick={() => setOpen(c)}>
              <span className="avatar">{initials(c.name || '?')}</span>
              <span className="cell-main">
                <strong>{c.name || 'No name'}</strong>
                <span className="cell-sub">
                  {c.phone}, {plural(c.orders, 'order')}{c.consultations ? `, ${plural(c.consultations, 'visit')}` : ''}
                  {c.lastOrderAt ? `, ordered ${fmtRelative(c.lastOrderAt)}` : ''}
                </span>
              </span>
              <span className="small price">{formatTk(c.spentPoisha)}</span>
            </button>
          ))}
        </div>
      ) : null}
      {rows ? <Pager page={page} more={rows.length === 30} onChange={setPage} /> : null}
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Customer">
        {open ? <CustomerDetail row={open} /> : null}
      </Sheet>
    </>
  );
}

function CustomerDetail({ row }: { row: Row }) {
  const { data: c, error } = useGet<Detail>(`/admin/customers/${row.id}`);
  const rated = (c?.orders ?? []).filter((o) => o.rating);
  return (
    <div className="stack">
      <div className="row">
        <span className="avatar lg">{initials(row.name || '?')}</span>
        <span className="grow">
          <strong style={{ fontSize: '1.2rem' }}>{row.name || 'No name'}</strong>
          <span className="muted small" style={{ display: 'block' }}>Customer since {fmtDay(row.createdAt)}</span>
        </span>
        <a className="btn small" href={telLink(row.phone)} aria-label="Call"><Icon name="phone" size={18} /></a>
      </div>
      <div className="stats">
        <StatTile label="Spent in total" value={formatTk(row.spentPoisha)} />
        <StatTile label="Orders" value={row.orders} hint={c ? `${c.deliveredOrders} delivered` : undefined} />
        {rated.length ? <StatTile label="Rates us" value={(rated.reduce((s, o) => s + o.rating!, 0) / rated.length).toFixed(1)} hint={`from ${plural(rated.length, 'order')}`} /> : null}
      </div>
      {error && !c ? <p className="error">{error.message}</p> : null}
      {c ? <CustomerHistory c={c} /> : error ? null : <SkeletonList rows={3} />}
    </div>
  );
}

function CustomerHistory({ c }: { c: Detail }) {
  return (
    <>
      {c.addresses.length ? (
        <>
          <p className="group-label">Addresses</p>
          <div className="group">
            {c.addresses.map((a) => (
              <div key={a.id}>
                <span className="cell-main">
                  <strong>{a.label}, {a.zone.name}</strong>
                  <span className="cell-sub">{a.line}, {a.phone}</span>
                </span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <p className="group-label">Orders</p>
      {c.orders.length ? (
        <div className="group">
          {c.orders.map((o) => (
            <Link key={o.id} href={`/admin/orders?open=${o.id}`} className="chev">
              <span className="cell-main">
                <strong className="mono">{o.code}</strong>
                <span className="cell-sub">{fmtWhen(o.createdAt)}{o.rating ? <> <Stars n={o.rating} size={12} /></> : null}</span>
              </span>
              <span className="cell-end">
                <span className={`chip ${statusTone(o.status)}`}>{statusLabel(o.status)}</span>
                <span className="small mono">{formatTk(o.totalPoisha)}</span>
              </span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="muted small">No orders yet.</p>
      )}
      {c.consultations.length ? (
        <>
          <p className="group-label">Doctor visits</p>
          <div className="group">
            {c.consultations.map((x) => (
              <div key={x.id}>
                <span className="cell-main">
                  <strong>{x.doctor?.user.name ?? 'Doctor on call'}</strong>
                  <span className="cell-sub">{fmtWhen(x.startsAt)}, {x.code}</span>
                </span>
                <span className={`chip ${statusTone(x.status)}`}>{statusLabel(x.status)}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
