'use client';

import { EmptyState, fmtDay, fmtSpan, fmtWhen, formatTk, Link, ORDER_STEPS, say, Segmented, SkeletonList, statusLabel, statusTone, T, useLang, useRouter } from '@albarakah/ui';
import { useState } from 'react';
import { useApi, useGet } from '@/lib/api';
import { reorder } from '@/lib/reorder';

interface Row {
  id: string; code: string; status: string; type: string; totalPoisha: number; promisedBy: string; createdAt: string; slotStart?: string | null; slotEnd?: string | null;
  rating: number | null; addressSnapshot: { label?: string; line?: string } | null; items: { nameSnapshot: string; qty: number }[];
}

export default function OrdersPage() {
  useLang();
  const { user, ready } = useApi();
  const router = useRouter();
  const [scope, setScope] = useState<'active' | 'past'>('active');
  const [page, setPage] = useState(1);
  const { data: orders, pending, error } = useGet<Row[]>(user ? `/orders?scope=${scope}&page=${page}` : null, { pollMs: scope === 'active' ? 30_000 : undefined });

  if (ready && !user) {
    return (
      <div className="page">
        <h1 className="title"><T>Orders</T></h1>
        <EmptyState icon="box" title={<T>Sign in to see your orders</T>} action={<Link className="btn primary" href="/login?next=/orders"><T>Sign in</T></Link>} />
      </div>
    );
  }

  return (
    <div className="page stack">
      <h1 className="title"><T>Orders</T></h1>
      <Segmented
        label={say('Orders')}
        value={scope}
        onChange={(v) => {
          setScope(v);
          setPage(1);
        }}
        options={[{ value: 'active', label: <T>In progress</T> }, { value: 'past', label: <T>Past</T> }]}
      />
      {error ? <p className="error" role="alert">{say(error.message)}</p> : null}
      {pending || !ready ? <SkeletonList rows={3} /> : null}
      {orders && orders.length === 0 && page === 1 ? (
        <EmptyState
          icon={scope === 'active' ? 'bike' : 'receipt'}
          title={scope === 'active' ? <T>Nothing on the way</T> : <T>No past orders</T>}
          action={<Link className="btn primary" href="/search"><T>Browse medicines</T></Link>}
        />
      ) : null}
      <div className="stack stagger">
        {orders?.map((o) => (
          <Link key={o.id} className="card order-card press" href={`/orders/${o.id}`}>
            <span className="row between">
              <span className={`chip ${statusTone(o.status)}`}>{statusLabel(o.status)}</span>
              <span className="price">{formatTk(o.totalPoisha)}</span>
            </span>
            {scope === 'active' && ORDER_STEPS.includes(o.status as 'PLACED') ? (
              <span className="order-steps" aria-hidden="true">
                {ORDER_STEPS.map((st, i) => <i key={st} className={i <= ORDER_STEPS.indexOf(o.status as 'PLACED') ? 'on' : undefined} />)}
              </span>
            ) : null}
            <strong className="order-items">{o.items.map((i) => `${i.nameSnapshot} × ${i.qty}`).join(', ') || o.code}</strong>
            {o.addressSnapshot?.line ? <span className="muted small">{say(o.addressSnapshot.label ?? '')}, {o.addressSnapshot.line}</span> : null}
            <span className="row between">
              <span className="muted small">{scope === 'past' ? fmtWhen(o.createdAt) : say`Arriving ${o.slotStart && o.slotEnd ? `${fmtDay(o.slotStart)}, ${fmtSpan(o.slotStart, o.slotEnd)}` : say`by ${fmtWhen(o.promisedBy)}`}`}</span>
              {scope === 'past' && o.status !== 'PLACED' ? (
                <button
                  type="button"
                  className="btn small"
                  onClick={async (e) => {
                    e.preventDefault();
                    if (await reorder(o.id)) router.push('/cart');
                  }}
                >
                  <T>Reorder</T>
                </button>
              ) : null}
            </span>
          </Link>
        ))}
      </div>
      {orders && (page > 1 || orders.length >= 30) ? (
        <div className="row between">
          <button className="btn small" disabled={page === 1} onClick={() => setPage((p) => p - 1)}><T>Newer</T></button>
          <span className="muted small">{say`Page ${page}`}</span>
          <button className="btn small" disabled={orders.length < 30} onClick={() => setPage((p) => p + 1)}><T>Older</T></button>
        </div>
      ) : null}
    </div>
  );
}
