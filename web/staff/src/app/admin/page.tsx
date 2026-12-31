'use client';

import { formatTk } from '@albarakah/domain';
import { AreaChart, BarList, Count, fmtRelative, fmtShortDay, Icon, type IconName, LargeTitle, Link, plural, Rating, Segmented, SkeletonList, statusLabel, useFlip } from '@albarakah/ui';
import { useState } from 'react';
import { useGet } from '@/lib/api';
import { pct } from '@/lib/app';
import type { Counts, Dashboard } from '@/lib/types';

type Range = '7' | '14' | '30' | '90';
interface Available {
  onDutyInterns: number;
  specialistsToday: number;
  total: number;
  specialists: { id: string; specialty: string; user: { name: string } }[];
  overdueInstant: { id: string; code: string; updatedAt: string; areaLabel?: string; organization?: { name: string } | null; doctor: { user: { name: string } } | null }[];
  liveDoctors?: number; waitingRequests?: number;
}
interface Task { key: string; href: string; icon: IconName; bad?: boolean; title: string; sub: string }

function tasksOf(k: Dashboard['kpis'], doctors?: Available, placed = 0): Task[] {
  return [
    ...(doctors?.overdueInstant ?? []).map((c) => ({
      key: c.id, href: '/admin/consultations', icon: 'stetho' as const, bad: true,
      title: `Nobody has picked up ${c.code}`,
      sub: `${c.doctor ? `Waiting for ${c.doctor.user.name}` : 'No live doctor has answered'}${c.organization ? ` at ${c.organization.name}` : ''}, since ${fmtRelative(c.updatedAt)}`,
    })),
    ...(k.lateNow ? [{ key: 'late', href: '/admin/orders?late=1', icon: 'clock' as const, bad: true, title: plural(k.lateNow, 'late order'), sub: 'Past the promised time and still open' }] : []),
    ...(k.pendingRx ? [{ key: 'rx', href: '/admin/orders?status=PLACED', icon: 'rx' as const, title: `${plural(k.pendingRx, 'prescription')} to check`, sub: 'Orders waiting for a pharmacist' }] : []),
    ...(placed ? [{ key: 'placed', href: '/admin/orders?status=PLACED', icon: 'bag' as const, title: `${plural(placed, 'new order')} to confirm`, sub: 'Placed by customers and not started yet' }] : []),
    ...(k.orderRefunds ? [{ key: 'order-refund', href: '/admin/orders?refund=1', icon: 'undo' as const, title: `${plural(k.orderRefunds, 'order refund')} due`, sub: 'Paid by bKash, then cancelled or not delivered' }] : []),
    ...(k.visitRefunds ? [{ key: 'visit-refund', href: '/admin/consultations?view=refund', icon: 'undo' as const, title: `${plural(k.visitRefunds, 'visit refund')} due`, sub: 'Paid for, but the visit never happened' }] : []),
  ];
}

export default function AdminDashboard() {
  const [days, setDays] = useState<Range>('7');
  const { data, error, pending, stale, refetch } = useGet<Dashboard>(`/admin/dashboard?days=${days}`, { pollMs: 60_000, staleMs: 20_000, keep: true });
  const { data: doctors } = useGet<Available>('/admin/doctors/available', { pollMs: 60_000 });
  const { data: orders } = useGet<Counts>('/admin/orders/counts', { pollMs: 30_000 });
  const k = data?.kpis;

  return (
    <>
      <LargeTitle
        sub={data ? `Updated ${fmtRelative(data.generatedAt)}` : 'Today, and how the store is doing'}
        action={<button className="btn small" onClick={() => void refetch()}>Refresh</button>}
      >
        Dashboard
      </LargeTitle>

      {error && !data ? <p className="error">{error.message}</p> : null}
      {pending ? <SkeletonList rows={6} /> : null}

      {k && data ? (
        <div className="stack stagger dash">
          <Tasks tasks={tasksOf(k, doctors, orders?.counts.PLACED)} />

          {data.late.length ? (
            <section className="panel dash-late">
              <div className="panel-title">Running late <Link href="/admin/orders?late=1" className="muted">See all</Link></div>
              <div className="dash-late-list">
              {data.late.map((o) => (
                <Link key={o.id} href={`/admin/orders?open=${o.id}`} className="line-item">
                  <span><strong className="mono">{o.code}</strong> {o.customer.name}<span className="muted small">, {statusLabel(o.status).toLowerCase()}</span></span>
                  <span className="late">due {fmtRelative(o.promisedBy)}</span>
                </Link>
              ))}
              </div>
            </section>
          ) : null}

          <div className="dash-grid">
            <section className={`panel dash-sales${stale ? ' stale' : ''}`}>
              <div className="dash-top">
              <div className="dash-total">
                <strong><Count to={k.revenuePoisha} format={formatTk} /></strong>
                <span>delivered sales <Change v={k.revenueChange} /></span>
              </div>
              <Segmented<Range>
                label="Range"
                value={days}
                onChange={setDays}
                options={[
                  { value: '7', label: '7 days' },
                  { value: '14', label: '14 days' },
                  { value: '30', label: '30 days' },
                  { value: '90', label: '90 days' },
                ]}
              />
              </div>
              <AreaChart label="Delivered sales per day" height={250} format={formatTk} points={data.series.map((s) => ({ x: fmtShortDay(s.date), y: s.revenuePoisha }))} />
              <dl className="dash-foot">
                <div><dt>Orders</dt><dd><Count to={k.orders} /> <Change v={k.ordersChange} /></dd></div>
                <div><dt>Average order</dt><dd><Count to={k.avgOrderPoisha} format={formatTk} /></dd></div>
                <div><dt>New customers</dt><dd><Count to={k.newCustomers} /> <Change v={k.newCustomersChange} /></dd></div>
              </dl>
            </section>

            <section className="panel dash-now">
              <div className="panel-title">Right now</div>
              <Link href="/admin/orders" className="line-item">
                <span>Sold today</span>
                <span><strong><Count to={k.todayRevenuePoisha} format={formatTk} /></strong> <span className="muted">from {plural(k.todayOrders, 'order')}</span></span>
              </Link>
              {doctors ? (
                <Link href="/admin/consultations" className="line-item">
                  <span>Doctors ready for a call</span>
                  <span>
                    <strong className={doctors.liveDoctors ?? doctors.onDutyInterns ? undefined : 'late'}>{doctors.liveDoctors ?? doctors.onDutyInterns}</strong>
                    {doctors.waitingRequests ? <span className="late"> {plural(doctors.waitingRequests, 'patient')} waiting</span> : null}
                  </span>
                </Link>
              ) : null}
              <Link href="/admin/people" className="line-item">
                <span>Cash with riders</span>
                <strong className={k.cashWithRidersPoisha > 2_000_000 ? 'late' : undefined}>{formatTk(k.cashWithRidersPoisha)}</strong>
              </Link>
              <div className="line-item">
                <span>Orders cancelled</span>
                <strong className={k.cancelRate > 0.1 ? 'late' : undefined}>{pct(k.cancelRate)}</strong>
              </div>
              <div className="line-item">
                <span>Customer rating</span>
                {k.rating ? <span className="row" style={{ gap: 8 }}><Rating value={k.rating} /> <span className="muted">{plural(k.ratingCount, 'review')}</span></span> : <span className="muted">None yet</span>}
              </div>
            </section>
            <section className={`panel${stale ? ' stale' : ''}`}>
              <div className="panel-title">Where the orders are</div>
              {Object.keys(data.byStatus).length ? (
                <BarList items={Object.entries(data.byStatus).sort((a, b) => b[1] - a[1]).map(([s, n]) => ({ label: statusLabel(s), value: n }))} />
              ) : (
                <p className="muted small">No orders in these {days} days.</p>
              )}
            </section>
            <section className={`panel${stale ? ' stale' : ''}`}>
              <div className="panel-title">Best sellers <span className="muted">packs sold</span></div>
              {data.topMedicines.length ? (
                <BarList items={data.topMedicines.map((m) => ({ label: m.name, value: m.qty, sub: formatTk(m.revenuePoisha) }))} />
              ) : (
                <p className="muted small">No sales in these {days} days.</p>
              )}
            </section>
            <section className={`panel${stale ? ' stale' : ''}`}>
              <div className="panel-title">Doctor visits <Link href="/admin/consultations" className="muted">See all</Link></div>
              {Object.keys(data.consultations).length ? (
                <BarList items={Object.entries(data.consultations).sort((a, b) => b[1].count - a[1].count).map(([s, v]) => ({ label: statusLabel(s), value: v.count, sub: v.feePoisha ? formatTk(v.feePoisha) : undefined }))} />
              ) : (
                <p className="muted small">No visits in these {days} days.</p>
              )}
            </section>
            <section className="panel">
              <div className="panel-title">Specialists today {doctors ? <span className="muted">{plural(doctors.total, 'doctor')} in all</span> : null}</div>
              {doctors?.specialists.length ? doctors.specialists.map((d) => (
                <Link key={d.id} href={`/admin/doctors/${d.id}`} className="line-item">
                  <strong>{d.user.name}</strong>
                  <span className="muted">{d.specialty}</span>
                </Link>
              )) : <p className="muted small">No specialist sees patients today.</p>}
            </section>
            <section className="panel">
              <div className="panel-title">Low stock <Link href="/admin/medicines?filter=low" className="muted">Restock</Link></div>
              {data.lowStock.length ? data.lowStock.map((m) => (
                <div key={m.id} className="line-item">
                  <span>{m.name} <span className="muted small">{m.strength}</span></span>
                  <span className={m.stock === 0 ? 'late' : 'muted'}>{m.stock ? `${m.stock} left` : 'Sold out'}</span>
                </div>
              )) : <p className="muted small">Every medicine is above its reorder level.</p>}
            </section>
            <section className="panel">
              <div className="panel-title">Expiring within 60 days <Link href="/admin/medicines?filter=expiring" className="muted">Review</Link></div>
              {data.expiring.length ? data.expiring.map((b) => (
                <div key={b.id} className="line-item">
                  <span>{b.medicine.name} <span className="muted small">batch {b.batchNo}</span></span>
                  <span className="muted">{plural(b.qtyRemaining, 'pack')}, {fmtShortDay(b.expiresAt)}</span>
                </div>
              )) : <p className="muted small">No batch expires soon.</p>}
            </section>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** Work that waits for somebody in the office. Each line slides away once it is done. */
function Tasks({ tasks }: { tasks: Task[] }) {
  const list = useFlip<HTMLDivElement>();
  return (
    <div className="group flip" ref={list}>
      {tasks.length ? tasks.map((t) => (
        <Link key={t.key} data-k={t.key} href={t.href} className="chev">
          <span className={`cell-icon ${t.bad ? 'bad' : 'warn'}`}><Icon name={t.icon} size={18} /></span>
          <span className="cell-main"><strong>{t.title}</strong><span className="cell-sub">{t.sub}</span></span>
        </Link>
      )) : (
        <div data-k="clear">
          <span className="cell-icon"><Icon name="check" size={18} /></span>
          <span className="cell-main"><strong>Nothing is waiting for you</strong><span className="cell-sub">Late orders, prescriptions to check and refunds show up here</span></span>
        </div>
      )}
    </div>
  );
}

function Change({ v }: { v: number | null }) {
  const p = v === null ? 0 : Math.round(v * 100);
  if (!p) return null;
  return <span className={`stat-delta ${p > 0 ? 'up' : 'down'}`} title="Against the same number of days before"><Icon name={p > 0 ? 'up' : 'down'} size={13} />{Math.abs(p)}%</span>;
}
