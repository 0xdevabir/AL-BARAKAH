'use client';

import { Bi, bnNum, Count, EmptyState, formatTk, haptic, Icon, Link, plural, say, T, toast, useLang, useRouter } from '@albarakah/ui';
import { pieceNoun } from '@albarakah/domain';
import { useEffect, useRef, useState } from 'react';
import { FormGlyph } from '@/components/FormGlyph';
import { QuickOrder } from '@/components/QuickOrder';
import { Stepper } from '@/components/Stepper';
import { type CartLine, lineKey } from '@/lib/cart';
import { useCart } from '@/lib/useCart';

export default function CartPage() {
  useLang();
  const { cart, lines: live, rx } = useCart();
  const router = useRouter();
  const [quick, setQuick] = useState(false);
  // A quick order empties the cart; keep showing it until the order page is there.
  const [ordered, setOrdered] = useState<CartLine[]>();
  const lines = ordered ?? live;
  const [leaving, setLeaving] = useState<string[]>([]);
  // A saved cart is only known in the browser: do not flash "empty" before it is read.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Leaving the page before a row has folded away must still remove it.
  const pending = useRef(new Map<string, () => void>());
  useEffect(() => () => pending.current.forEach((run) => run()), []);

  function remove(l: CartLine) {
    const key = lineKey(l);
    if (pending.current.has(key)) return;
    const at = lines.indexOf(l);
    const run = () => {
      clearTimeout(timer);
      pending.current.delete(key);
      cart.setQty(l.id, 0, l.unit);
      setLeaving((x) => x.filter((k) => k !== key));
    };
    const timer = setTimeout(run, 280);
    pending.current.set(key, run);
    haptic('light');
    setLeaving((x) => [...x, key]);
    toast(say`${l.name} removed`, 'info', {
      label: 'Undo',
      run: () => {
        pending.current.get(key)?.();
        cart.putBack(l, at);
      },
    });
  }

  const staying = lines.filter((l) => !leaving.includes(lineKey(l)));
  const subtotal = staying.reduce((n, l) => n + l.qty * l.pricePoisha, 0);
  // Not sold online any more, but an old saved cart can still hold one.
  const restricted = staying.some((l) => l.isRx);

  if (!mounted) return <div className="page"><h1 className="title"><T>Cart</T></h1></div>;
  if (!lines.length) {
    return (
      <div className="page">
        <h1 className="title"><T>Cart</T></h1>
        <EmptyState icon="bag" title={<T>Your cart is empty</T>} action={<><Link className="btn primary" href="/search">{say('Browse medicines')}</Link><Link className="btn" href="/prescription">{say('Send a prescription')}</Link></>}>
          <T>Add medicines yourself, or send a photo of your prescription and we fill it for you.</T>
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="page co cart-page">
      <h1 className="title co-head"><T>Cart</T></h1>
      <div className="co-main stack">
        {rx ? (
          <div className="notice row between" style={{ gap: 10 }}>
            <span>{say`From ${rx.doctor}’s prescription`}{' '}<span className="mono">{rx.code}</span></span>
            <button type="button" className="btn small ghost" onClick={() => cart.setRx(null)}><T>Unlink</T></button>
          </div>
        ) : null}
        <div className="group cart-rows">
          {lines.map((l) => (
            <div key={lineKey(l)} className={`cart-fold${leaving.includes(lineKey(l)) ? ' gone' : ''}`} inert={leaving.includes(lineKey(l))}>
              <div>
                <div className="cart-row">
                  <Link href={`/medicine/${l.slug}`} aria-label={l.name}><FormGlyph form={l.form} /></Link>
                  <div className="grow">
                    <Link href={`/medicine/${l.slug}`}><strong>{l.name}</strong></Link>
                    {l.strength || l.unit === 'PIECE' ? (
                      <span className="muted small">
                        {[l.strength, l.unit === 'PIECE' ? say`loose ${pieceNoun(l.form, 2)} at ${formatTk(l.pricePoisha)} each` : ''].filter(Boolean).join(', ')}
                      </span>
                    ) : null}
                    <span className="price"><Count still to={l.pricePoisha * l.qty} format={formatTk} /></span>
                    {l.isRx ? <span className="error small"><T>Needs a prescription, so it can’t be bought from the cart.</T> <Link href="/prescription"><T>Send a prescription</T></Link></span> : null}
                  </div>
                  <Stepper qty={l.qty} label={l.name} onChange={(q) => (q ? cart.setQty(l.id, q, l.unit) : remove(l))} />
                </div>
              </div>
            </div>
          ))}
        </div>
        <Link className="btn ghost cart-more" href="/search"><Icon name="plus" size={18} /> <T>Add more medicines</T></Link>
        <button type="button" className="quick-row" disabled={restricted} onClick={() => setQuick(true)}>
          <span className="pick-icon" aria-hidden="true"><Icon name="bolt" size={22} /></span>
          <span className="grow">
            <strong><T>Quick order</T></strong>
            <span className="muted small"><T>Your usual address, the next free time, cash on delivery</T></span>
          </span>
          <Icon name="next" size={18} />
        </button>
      </div>
      <aside className="co-side">
        <div className="dock">
          <span className="grow dock-say">
            <span className="muted small"><Bi bn={`${bnNum(staying.length)}টি ওষুধ, ডেলিভারি ছাড়া`} en={`${plural(staying.length, 'item')}, before delivery`} /></span>
            <strong><Count still to={subtotal} format={formatTk} /></strong>
          </span>
          <button type="button" className="btn primary" disabled={restricted || !staying.length} onClick={() => router.push('/checkout')}><T>Checkout</T></button>
        </div>
      </aside>
      <QuickOrder open={quick} onClose={() => setQuick(false)} onPlaced={() => setOrdered(live)} />
    </div>
  );
}
