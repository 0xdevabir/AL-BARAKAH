'use client';

import { Bi, fmtDay, fmtSpan, formatTk, haptic, Link, plural, say, Sheet, Skeleton, T, useLang, useRouter } from '@albarakah/ui';
import { useEffect, useState } from 'react';
import type { Address } from '@/components/AddressComposer';
import { api } from '@/lib/api';
import { useCart } from '@/lib/useCart';

interface Slot { start: string; end: string }

/**
 * One tap to reorder with the usual choices: the first saved address, the earliest slot and cash on delivery.
 * Anything unusual (no address yet, no times left) goes through the full checkout instead.
 */
export function QuickOrder({ open, onClose, onPlaced }: { open: boolean; onClose: () => void; onPlaced: () => void }) {
  useLang();
  const router = useRouter();
  const { cart, lines, subtotal, rx } = useCart();
  const [address, setAddress] = useState<Address>();
  const [slot, setSlot] = useState<Slot>();
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setError('');
    void (async () => {
      if (!api.ready) await api.restore();
      if (!api.user) return router.push('/login?next=/cart');
      try {
        const [a, s] = await Promise.all([
          api.get<Address[]>('/addresses'),
          api.get<{ slots: Slot[] }>(`/delivery-slots?ids=${lines.map((l) => l.id).join(',')}`),
        ]);
        setAddress(a[0]);
        setSlot(s.slots[0]);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoaded(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the sheet opens
  }, [open]);

  async function place() {
    if (!address || !slot) return;
    setBusy(true);
    setError('');
    try {
      const order = await api.post<{ id: string }>('/orders', {
        idempotencyKey,
        addressId: address.id,
        type: 'NORMAL',
        paymentMethod: 'COD',
        slotStart: slot.start,
        ...(rx && lines.some((l) => rx.medicineIds.includes(l.id)) ? { consultationId: rx.consultationId } : {}),
        items: lines.map((l) => ({ medicineId: l.id, qty: l.qty, unit: l.unit ?? 'PACK' })),
      });
      haptic('success');
      onPlaced();
      cart.clear();
      router.replace(`/orders/${order.id}?placed=1`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const fee = address?.zone.deliveryFeePoisha ?? 0;
  const ready = loaded && address && slot;

  return (
    <Sheet open={open} onClose={onClose} title={say('Quick order')} heading={<T>Quick order</T>}>
      {!loaded ? (
        <div className="stack" aria-busy="true"><Skeleton h={190} r={18} /><Skeleton h={52} r={18} /></div>
      ) : !ready ? (
        <div className="stack">
          <p>
            {error
              ? error
              : !address
                ? <T>Save a delivery address once and quick order will use it next time.</T>
                : <T>No delivery times are open right now.</T>}
          </p>
          <Link className="btn primary block" href="/checkout"><T>Go to checkout</T></Link>
        </div>
      ) : (
        <div className="stack">
          <div className="group">
            <div className="row between"><span className="muted"><T>Deliver to</T></span><strong>{say(address.label)}</strong></div>
            <div className="row between"><span className="muted"><T>Arrives</T></span><strong>{fmtDay(slot.start)}, {fmtSpan(slot.start, slot.end)}</strong></div>
            <div className="row between"><span className="muted"><T>Payment</T></span><strong><T>Cash on delivery</T></strong></div>
            <div className="row between"><span className="muted">{say`${plural(lines.length, 'item')} and delivery`}</span><strong className="price">{formatTk(subtotal + fee)}</strong></div>
          </div>
          {error ? <p className="error" role="alert">{say(error)}</p> : null}
          <button className="btn primary block" type="button" disabled={busy} onClick={() => void place()}>
            {busy ? <T>Placing…</T> : <Bi bn={`${formatTk(subtotal + fee)} টাকার অর্ডার দিন`} en={`Place order for ${formatTk(subtotal + fee)}`} />}
          </button>
          <Link className="btn ghost block" href="/checkout"><T>Change details</T></Link>
        </div>
      )}
    </Sheet>
  );
}
