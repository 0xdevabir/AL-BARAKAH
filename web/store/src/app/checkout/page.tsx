'use client';

import { Back, fmtDay, fmtSpan, formatTk, haptic, Icon, type IconName, say, T, toast, useLang } from '@albarakah/ui';
import { pieceNoun } from '@albarakah/domain';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AddressPicks, Pick, TimePicks, useDelivery } from '@/components/Delivery';
import { OrderSlip } from '@/components/OrderSlip';
import { RxUpload, useRxUpload } from '@/components/RxUpload';
import { api, useApi } from '@/lib/api';
import { type CartLine, lineKey } from '@/lib/cart';
import { useCart } from '@/lib/useCart';

const STEPS = ['Address', 'Time', 'Payment'];
const TITLES = ['Where should we bring it?', 'When should it arrive?', 'How will you pay?'];

export default function CheckoutPage() {
  useLang();
  const router = useRouter();
  const { user, ready } = useApi();
  const live = useCart();
  // Once the order is placed the cart empties, but this page keeps showing what was ordered until it leaves.
  const [ordered, setOrdered] = useState<CartLine[]>();
  const lines = ordered ?? live.lines;
  const rx = live.rx && lines.some((l) => live.rx!.medicineIds.includes(l.id)) ? live.rx : null;
  // The first render on the server knows no cart; decide only after the browser has read it.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const d = useDelivery(mounted && !!user && lines.length > 0, [...new Set(lines.map((l) => l.id))].join(','));
  const up = useRxUpload();
  const [step, setStep] = useState(0);
  const [turn, setTurn] = useState<'on' | 'back'>();
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'BKASH'>('COD');
  const [notes, setNotes] = useState('');
  const [extra, setExtra] = useState<{ note?: boolean; rx?: boolean }>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!mounted || !ready) return;
    if (!user) router.replace('/login?next=/checkout');
    else if (!lines.length) router.replace('/cart');
  }, [mounted, ready, user, lines.length, router]);

  const subtotal = lines.reduce((n, l) => n + l.qty * l.pricePoisha, 0);
  const total = subtotal + d.deliveryFee + d.urgentFee;
  const reach = !d.address ? 0 : !d.timeOk ? 1 : 2;
  const when = d.urgent ? say`In about ${d.emergency.minutes} minutes` : d.slot ? `${fmtDay(d.slot.start)}, ${fmtSpan(d.slot.start, d.slot.end)}` : '';

  function go(to: number) {
    if (to === step || to > reach) return;
    haptic('light');
    setTurn(to > step ? 'on' : 'back');
    setStep(to);
    setError('');
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }

  async function place() {
    setBusy(true);
    setError('');
    let id: string;
    try {
      ({ id } = await api.post<{ id: string }>('/orders', {
        idempotencyKey,
        ...d.body,
        paymentMethod,
        ...(up.key ? { prescriptionKey: up.key } : {}),
        ...(rx ? { consultationId: rx.consultationId } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        items: lines.map((l) => ({ medicineId: l.id, qty: l.qty, unit: l.unit ?? 'PACK' })),
      }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    setOrdered(lines);
    live.cart.clear();
    if (paymentMethod === 'BKASH') {
      try {
        const { redirectUrl } = await api.post<{ redirectUrl: string }>('/payments/start', { purpose: 'ORDER', refId: id });
        location.href = redirectUrl;
        return;
      } catch {
        // The order exists, so take the customer to it: it has its own button to pay.
        toast('Your order is placed, but bKash did not open. You can pay from here.', 'bad');
        return router.replace(`/orders/${id}`);
      }
    }
    router.replace(`/orders/${id}?placed=1`);
  }

  if (!mounted || !user || !lines.length) return <div className="page" aria-busy="true" />;

  const says = [
    { label: say('Deliver to'), value: say(d.address?.label ?? 'Add an address') },
    { label: say('Arrives'), value: when || say('Choose a time') },
    { label: paymentMethod === 'BKASH' ? say('Pay with bKash') : say('Pay on delivery'), value: formatTk(total) },
  ][step]!;

  return (
    <div className="page co">
      <div className="co-head">
        {step === 0 ? <Back href="/cart"><T>Cart</T></Back> : <Back onClick={() => go(step - 1)}><T>Back</T></Back>}
        <ol className="co-steps">
          {STEPS.map((label, i) => (
            <li key={label} className={i < step ? 'done' : i === step ? 'on' : undefined}>
              <button type="button" aria-current={i === step ? 'step' : undefined} disabled={i > reach || busy} onClick={() => go(i)}><T>{label}</T></button>
            </li>
          ))}
        </ol>
      </div>

      <div className="co-main">
        <div key={step} className="co-turn stack" data-turn={turn}>
          <h1 className="title" ref={title} tabIndex={-1}><T>{TITLES[step]!}</T></h1>
          {d.error ? <p className="error" role="alert">{d.error}</p> : null}
          {step === 0 ? <AddressPicks d={d} /> : null}
          {step === 1 ? <TimePicks d={d} /> : null}
          {step === 2 ? (
            <>
              <div className="picks" role="radiogroup" aria-label={say('Payment')}>
                <Pick on={paymentMethod === 'COD'} icon="wallet" title={<T>Cash on delivery</T>} onPick={() => setPaymentMethod('COD')}><T>Pay the rider when it arrives</T></Pick>
                <Pick on={paymentMethod === 'BKASH'} icon="mobile" title={<T>bKash</T>} onPick={() => setPaymentMethod('BKASH')}><T>Pay now from your bKash account</T></Pick>
              </div>
              <div className="group co-check">
                <Change icon="map" label={say(d.address!.label)} value={`${d.address!.line}, ${d.address!.zone.name}`} what={say('address')} onClick={() => go(0)} />
                <Change icon={d.urgent ? 'bolt' : 'clock'} label={when} value={d.urgent ? <T line>Urgent delivery</T> : <T line>Delivery time</T>} what={say('time')} onClick={() => go(1)} />
                {rx ? (
                  <div>
                    <span className="pick-icon" aria-hidden="true"><Icon name="rx" size={20} /></span>
                    <span className="grow"><strong>{say`${rx.doctor}’s prescription`}</strong><span className="muted small"><T>Our pharmacist checks your order against it</T></span></span>
                  </div>
                ) : null}
              </div>
              {extra.note ? (
                <label className="field">
                  <span><T>Note for the pharmacist or rider</T></span>
                  <textarea className="input" autoFocus rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder={say('For example, call when you are at the gate')} />
                </label>
              ) : null}
              {extra.rx ? <RxUpload up={up} title={say('Add a photo of your prescription')} /> : null}
              {!extra.note || (!extra.rx && !rx) ? (
                <div className="co-extras">
                  {!extra.note ? <button type="button" className="btn small" onClick={() => setExtra((x) => ({ ...x, note: true }))}><Icon name="plus" size={16} /> <T>Add a note</T></button> : null}
                  {!extra.rx && !rx ? <button type="button" className="btn small" onClick={() => setExtra((x) => ({ ...x, rx: true }))}><Icon name="plus" size={16} /> <T>Add a prescription</T></button> : null}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      <aside className={`co-side${step === 2 ? ' due' : ''}`}>
        <OrderSlip
          title={say('Your order')}
          lines={lines.map((l) => ({
            key: lineKey(l), name: l.name, qty: l.qty, poisha: l.pricePoisha * l.qty,
            note: [l.strength, l.unit === 'PIECE' ? say`loose ${pieceNoun(l.form, 2)}` : ''].filter(Boolean).join(', '),
          }))}
          fees={[
            { label: say('Medicines'), poisha: subtotal },
            ...(d.address ? [d.urgent && d.zoneFee ? { label: say('Delivery'), poisha: 0, was: d.zoneFee } : { label: say('Delivery'), poisha: d.deliveryFee }] : []),
            ...(d.urgentFee ? [{ label: say('Urgent delivery'), poisha: d.urgentFee }] : []),
          ]}
          totalPoisha={total}
        />
        {error ? <p className="error" role="alert">{say(error)}</p> : null}
        <div className="dock">
          <span className="grow dock-say" key={step}>
            <span className="muted small"><T line>{says.label}</T></span>
            <strong>{says.value}</strong>
          </span>
          {step < 2 ? (
            <button className="btn primary" type="button" disabled={reach <= step} onClick={() => go(step + 1)}>
              <T>Next</T>
            </button>
          ) : (
            <button className="btn primary" type="button" disabled={busy || up.uploading} onClick={() => void place()}>
              {busy ? <T>Placing…</T> : paymentMethod === 'BKASH' ? <T>Pay now</T> : <T>Place order</T>}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

function Change({ icon, label, value, what, onClick }: { icon: IconName; label: string; value: React.ReactNode; what: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}>
      <span className="pick-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <span className="grow"><strong>{label}</strong><span className="muted small">{value}</span></span>
      <span className="co-change"><T>Change</T><span className="sr-only"> {what}</span></span>
    </button>
  );
}
