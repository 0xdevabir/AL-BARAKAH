'use client';

import { Back, confirmAction, EmptyState, fmtDay, fmtSpan, fmtTime, fmtWhen, formatTk, haptic, Icon, invalidate, Link, ORDER_STEPS, say, Skeleton, StarIcon, statusLabel, statusTone, T, toast, useLang, useRouter } from '@albarakah/ui';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { useSignedIn } from '@/lib/auth';
import { useLive } from '@/lib/live';
import { reorder } from '@/lib/reorder';
import { LiveTrack } from '@/components/LiveTrack';
import { OrderRoad } from '@/components/OrderRoad';
import { OrderSlip } from '@/components/OrderSlip';

interface Order {
  id: string; code: string; status: string; type: string; promisedBy: string; slotStart: string | null; slotEnd: string | null;
  subtotalPoisha: number; deliveryFeePoisha: number; emergencyFeePoisha: number; totalPoisha: number;
  paymentMethod: 'COD' | 'BKASH'; paymentStatus: string; deliveredAt: string | null; rating: number | null; feedback: string | null;
  handoverCode: string | null; notes: string | null;
  addressSnapshot: { label: string; line: string; phone?: string; lat?: number | null; lng?: number | null };
  items: { id: string; nameSnapshot: string; qty: number; unitPricePoisha: number; medicine: { slug: string; imageUrl: string } | null }[];
  events: { id: string; toStatus: string; createdAt: string; note?: string | null }[];
  rider: { name: string; phone: string } | null;
  riderAccepted?: boolean;
  prescriptionKey?: string | null;
}

const ENDED = ['DELIVERED', 'CANCELLED', 'FAILED'];
const STEP_COPY: Record<string, string> = {
  PLACED: 'We have your order',
  CONFIRMED: 'Pharmacist checked it',
  PACKED: 'Packed and sealed',
  ASSIGNED: 'A rider is picking it up',
  OUT_FOR_DELIVERY: 'On the way to you',
  DELIVERED: 'Delivered',
};

const HEADS: Record<string, string> = {
  PLACED: 'We have your order',
  CONFIRMED: 'Your medicines are being packed',
  PACKED: 'Packed and ready to go',
  ASSIGNED: 'Your rider is collecting it',
  OUT_FOR_DELIVERY: 'On the way to you',
  DELIVERED: 'Delivered',
  CANCELLED: 'Order cancelled',
  FAILED: 'We could not deliver this',
};

function OrderInner() {
  useLang();
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const user = useSignedIn(`/orders/${id}`);
  const path = user ? `/orders/${id}` : null;
  const { data: order, error } = useGet<Order>(path);
  const [busy, setBusy] = useState(false);
  const cancelling = useRef(false);
  const [fresh, setFresh] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const active = !!order && !ENDED.includes(order.status);
  useLive(user && active ? `/orders/${id}/events/ticket` : null, `/orders/${id}`, (e) => {
    invalidate(`/orders/${id}`);
    invalidate('/orders?');
    if (e.status === 'CANCELLED' && cancelling.current) return;
    haptic(e.status === 'DELIVERED' ? 'success' : 'light');
  });

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);

  // Show the payment result once, then drop it from the URL so a refresh does not repeat it.
  useEffect(() => {
    const p = search.get('payment');
    if (p === 'success') toast('Payment received');
    if (p === 'failed') toast('Payment failed. You can try again.', 'bad');
    if (search.has('placed')) {
      haptic('success');
      setFresh(true);
    }
    if (p || search.has('placed')) router.replace(`/orders/${id}`, { scroll: false });
  }, [search, router, id]);

  async function cancel() {
    if (!(await confirmAction({ title: 'Cancel this order?', message: 'You can only cancel before the pharmacist confirms it.', confirm: 'Cancel order', destructive: true }))) return;
    setBusy(true);
    cancelling.current = true;
    try {
      await api.post(`/orders/${id}/cancel`);
      toast('Order cancelled');
      invalidate(`/orders`);
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    setBusy(true);
    try {
      const { redirectUrl } = await api.post<{ redirectUrl: string }>('/payments/start', { purpose: 'ORDER', refId: id });
      location.href = redirectUrl;
    } catch (err) {
      toast((err as Error).message, 'bad');
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="page">
        <EmptyState icon="box" title={<T>We could not open this order</T>} action={<Link className="btn primary" href="/orders"><T>Your orders</T></Link>}>{say(error.message)}</EmptyState>
      </div>
    );
  }
  if (!order) return <OrderSkeleton />;

  const left = new Date(order.promisedBy).getTime() - now;
  const s = Math.max(0, Math.floor(left / 1000));
  const countdown = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const stepIndex = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);
  const at = (st: string) => [...order.events].reverse().find((e) => e.toStatus === st)?.createdAt;
  const lastNote = [...order.events].reverse().find((e) => e.note)?.note;

  const ridden = order.status === 'ASSIGNED' || order.status === 'OUT_FOR_DELIVERY';
  const heading = order.status === 'ASSIGNED' && !order.riderAccepted ? say('Finding your rider') : HEADS[order.status] ?? statusLabel(order.status);

  return (
    <div className="page co order-page">
      <div className="co-head"><Back href="/orders"><T>Orders</T></Back></div>

      <div className="co-main stack">
        <section className={`order-hero${fresh ? ' fresh' : ''}${active || order.status === 'DELIVERED' ? '' : ' ended'}`}>
          <div aria-live="polite"><h1 key={heading}><T>{heading}</T></h1></div>
          {active ? (
            order.type === 'EMERGENCY' ? (
              <p className="order-eta">{left > 0 ? <>{say('Arriving in')}{' '}<strong className="mono">{countdown}</strong></> : <strong><T>Arriving any minute</T></strong>}</p>
            ) : (
              <p className="order-eta">{say('Arriving')}{' '}<strong>{order.slotStart && order.slotEnd ? `${fmtDay(order.slotStart)}, ${fmtSpan(order.slotStart, order.slotEnd)}` : fmtWhen(order.promisedBy)}</strong></p>
            )
          ) : order.deliveredAt ? (
            <p className="order-eta">{fmtWhen(order.deliveredAt)}</p>
          ) : null}
          {active || order.status === 'DELIVERED' ? <OrderRoad status={order.status} /> : null}
          <p className="order-code">{say('Order')}{' '}<span className="mono">{order.code}</span></p>
        </section>

        {order.status === 'PLACED' && !order.items.length ? (
          <p className="notice"><T>Our pharmacist is reading your prescription and will call you to confirm the medicines and price before packing.</T></p>
        ) : null}
        {order.status === 'FAILED' && lastNote ? <p className="notice bad">{lastNote}</p> : null}

        {order.handoverCode ? (
          <div className="card order-hand">
            <strong><T>Give this code to the rider</T></strong>
            <div className="codebox" aria-label={say`Handover code ${order.handoverCode.split('').join(' ')}`}>
              {order.handoverCode.split('').map((c, i) => <span key={i}>{c}</span>)}
            </div>
            <span className="muted small"><T>Only share it once the medicines are in your hand.</T></span>
          </div>
        ) : null}

        {ridden ? <LiveTrack orderId={order.id} status={order.status} /> : null}

        {order.rider ? (
          <div className="card row between">
            <span>
              <span className="muted small" style={{ display: 'block' }}>{say('Your rider')}</span>
              <strong>{order.rider.name}</strong>
            </span>
            <a className="btn primary small" href={`tel:${order.rider.phone}`}><Icon name="phone" size={16} />{' '}{say('Call')}</a>
          </div>
        ) : null}

        {order.status === 'DELIVERED' ? <Rate order={order} /> : null}

        {order.status !== 'CANCELLED' ? (
          <div className="card">
            <div className="track">
              {ORDER_STEPS.map((st, i) => {
                const done = stepIndex > i || order.status === 'DELIVERED';
                const isNow = stepIndex === i && active;
                const when = at(st);
                return (
                  <div key={st} className={`track-step${done ? ' done' : ''}${isNow ? ' now' : ''}`} aria-current={isNow ? 'step' : undefined}>
                    <span className="track-dot" />
                    <span className="track-text">
                      <strong><T>{STEP_COPY[st]!}</T></strong>
                      {when ? <span className="muted small">{fmtTime(when)}</span> : null}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <aside className="co-side due">
        <OrderSlip
          title={say('What you ordered')}
          lines={order.items.map((i) => ({ key: i.id, name: i.nameSnapshot, qty: i.qty, poisha: i.unitPricePoisha * i.qty, ...(i.medicine ? { href: `/medicine/${i.medicine.slug}` } : {}) }))}
          fees={order.items.length ? [
            { label: say('Medicines'), poisha: order.subtotalPoisha },
            { label: say('Delivery'), poisha: order.deliveryFeePoisha },
            ...(order.emergencyFeePoisha ? [{ label: say('Urgent delivery'), poisha: order.emergencyFeePoisha }] : []),
          ] : []}
          totalPoisha={order.totalPoisha}
          totalLabel={order.items.length ? say('Total') : say('Delivery so far')}
        >
          <p className="slip-foot"><Icon name="wallet" size={18} /><span>{order.paymentMethod === 'BKASH' ? say`bKash, ${statusLabel(order.paymentStatus).toLowerCase()}` : order.paymentStatus === 'PAID' ? say('Paid in cash') : say('Cash on delivery')}</span></p>
          <p className="slip-foot"><Icon name="map" size={18} /><span><strong>{say(order.addressSnapshot.label)}</strong> {order.addressSnapshot.line}</span></p>
          {order.notes ? <p className="slip-foot"><Icon name="chat" size={18} /><span>{order.notes}</span></p> : null}
        </OrderSlip>

        {active && order.paymentMethod === 'BKASH' && order.paymentStatus !== 'PAID' ? (
          <button className="btn primary block" type="button" disabled={busy} onClick={() => void pay()}>{say`Pay ${formatTk(order.totalPoisha)} with bKash`}</button>
        ) : null}
        {!active && order.items.length ? (
          <button
            className="btn primary block"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              if (await reorder(order.id)) router.push('/cart');
              setBusy(false);
            }}
          >
            <T>Order again</T>
          </button>
        ) : null}
        {order.status === 'PLACED' ? (
          <button className="btn danger block" type="button" disabled={busy} onClick={() => void cancel()}><T>Cancel order</T></button>
        ) : null}
      </aside>
    </div>
  );
}

function Rate({ order }: { order: Order }) {
  useLang();
  const [stars, setStars] = useState(order.rating ?? 0);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const done = order.rating !== null;

  async function send() {
    setBusy(true);
    try {
      await api.post(`/orders/${order.id}/rate`, { rating: stars, ...(feedback.trim() ? { feedback: feedback.trim() } : {}) });
      haptic('success');
      toast('Thanks for your rating');
      invalidate(`/orders/${order.id}`);
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack">
      <strong>{done ? <T>Your rating</T> : <T>How was your delivery?</T>}</strong>
      <div className="stars" role="radiogroup" aria-label={say('Rating')}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={say`${n} star${n > 1 ? 's' : ''}`}
            className={n <= stars ? 'on' : undefined}
            disabled={done}
            onClick={() => {
              haptic('light');
              setStars(n);
            }}
          >
            <StarIcon size={30} />
          </button>
        ))}
      </div>
      {done ? (
        order.feedback ? <p className="muted">“{order.feedback}”</p> : null
      ) : stars ? (
        <>
          <textarea className="input" rows={2} maxLength={500} placeholder={stars < 4 ? say('What went wrong?') : say('Anything to add? (optional)')} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <button className="btn primary block" disabled={busy} onClick={() => void send()}><T>Send</T></button>
        </>
      ) : null}
    </div>
  );
}

function OrderSkeleton() {
  return (
    <div className="page stack" aria-busy="true">
      <Skeleton h={40} w={110} r={20} />
      <Skeleton h={250} r={28} />
      <Skeleton h={220} r={18} />
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <OrderInner />
    </Suspense>
  );
}
