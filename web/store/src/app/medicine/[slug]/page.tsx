'use client';

import { type ApiError, Back, Count, EmptyState, formatTk, glide, haptic, Icon, Link, say, Skeleton, T, useLang } from '@albarakah/ui';
import { pieceNoun } from '@albarakah/domain';
import { useParams, useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { FormGlyph } from '@/components/FormGlyph';
import { ProductCard } from '@/components/ProductCard';
import { Stepper } from '@/components/Stepper';
import { lineFor, UnitToggle, useUnit } from '@/components/UnitToggle';
import { useGet } from '@/lib/api';
import { cart, type Medicine } from '@/lib/cart';
import { cardIsBehind, openedMedicine } from '@/lib/opened';

export default function MedicinePage() {
  useLang();
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { data, error } = useGet<Medicine>(`/medicines/${slug}`, { staleMs: 60_000 });
  // Opened from a card: everything the card knew is on screen at once.
  const [card] = useState(() => (typeof window === 'undefined' ? null : openedMedicine()));
  const med = data ?? (card?.slug === slug ? card : undefined);
  const { data: alts } = useGet<Medicine[]>(`/medicines/${slug}/alternatives`, { staleMs: 120_000 });
  const [photoFailed, setPhotoFailed] = useState(false);
  const { unit, setUnit, canChoose } = useUnit(med);
  const qty = useSyncExternalStore(
    (cb) => cart.subscribe(cb),
    () => (med ? cart.qtyOf(med.id, unit) : 0),
    () => 0,
  );

  if (error && !med) {
    const missing = (error as ApiError).status === 404;
    return (
      <div className="page stack">
        <Back href="/search"><T>Pharmacy</T></Back>
        <EmptyState icon="pill" title={missing ? <T>We could not find this medicine</T> : <T>This medicine did not load</T>} action={<Link className="btn primary" href="/search"><T>Search medicines</T></Link>}>
          {missing ? say('The link may be old, or the name may have changed.') : say(error.message)}
        </EmptyState>
      </div>
    );
  }

  if (!med) {
    return (
      <div className="page stack" aria-busy="true">
        <Skeleton h={300} r={30} />
        <Skeleton h={34} w="70%" />
        <Skeleton h={30} w={120} />
        <Skeleton h={140} r={18} />
      </div>
    );
  }

  const cheaper = alts?.filter((a) => a.inStock && a.pricePoisha < med.pricePoisha) ?? [];
  const saving = cheaper.length ? med.pricePoisha - Math.min(...cheaper.map((a) => a.pricePoisha)) : 0;
  const loose = unit === 'PIECE';
  const price = loose ? med.piecePricePoisha : med.pricePoisha;
  const available = loose ? med.looseInStock : med.inStock;
  const noun = pieceNoun(med.form);

  return (
    <div className="page stack med-page">
      <Link href="/search" className="btn small back glass" onClick={glide('medicine-back', () => (cardIsBehind() ? router.back() : router.push('/search')))}><Icon name="back" size={18} /><T>Back</T></Link>
      <div className="med-top">
        <div className="med-stage">
          {med.imageUrl && !photoFailed
            ? <img src={med.imageUrl} alt="" width={320} height={320} referrerPolicy="no-referrer" onError={() => setPhotoFailed(true)} />
            : <FormGlyph form={med.form} />}
        </div>
        <div className="med-main stack">
          <div>
            <h1>{med.name}</h1>
            <p className="med-kind">{[med.strength, med.form && say(med.form)].filter(Boolean).join(' ')}</p>
          </div>
          {med.isRx || !available || med.sourcingDays ? (
            <div className="tags">
              {med.isRx ? <span className="chip warn"><Icon name="rx" size={15} /><T line>Prescription needed</T></span> : null}
              {!available ? <span className="chip off"><T>Out of stock</T></span> : null}
              {available && med.sourcingDays ? <span className="chip warn"><Icon name="clock" size={15} />{say`Takes ${med.sourcingDays} more day${med.sourcingDays === 1 ? '' : 's'}`}</span> : null}
            </div>
          ) : null}
          <p className="med-price">
            <strong><Count still to={price} format={formatTk} /></strong>
            {canChoose ? <span className="muted">{loose ? say`for one ${noun}` : say`for a pack of ${med.piecesPerPack}`}</span> : med.packSize ? <span className="muted">{say`for ${med.packSize}`}</span> : null}
          </p>
          {canChoose ? <UnitToggle medicine={med} unit={unit} onChange={setUnit} /> : null}
          <div className="group">
            <Link className="row between" href={`/search?q=${encodeURIComponent(med.genericName)}`}>
              <span className="muted"><T>Generic</T></span>
              <span className="med-go">{med.genericName}<Icon name="next" size={16} /></span>
            </Link>
            {med.manufacturer ? <div className="row between"><span className="muted"><T>Made by</T></span><span>{med.manufacturer}</span></div> : null}
            {med.packSize ? <div className="row between"><span className="muted"><T line>Pack</T></span><span>{med.packSize}</span></div> : null}
          </div>
          <div className={`dock${!available ? ' gone' : ''}`}>
            {!available ? (
              <>
                <span className="muted grow" style={{ fontWeight: 600 }}><T>Out of stock</T></span>
                <Link className="btn primary" href={`/requests?id=${med.id}&name=${encodeURIComponent(`${med.name} ${med.strength}`.trim())}`}><T>Request it</T></Link>
              </>
            ) : qty ? (
              <>
                <Stepper qty={qty} label={loose ? `${med.name} ${say(`${noun}s`)}` : med.name} onChange={(q) => cart.setQty(med.id, q, unit)} />
                <Link className="btn primary grow" href="/cart"><T>View cart</T></Link>
              </>
            ) : (
              <button
                className="btn primary block"
                type="button"
                onClick={() => {
                  haptic('light');
                  cart.add(lineFor(med, unit));
                }}
              >
                {loose ? say`Add 1 ${noun} for ${formatTk(price)}` : say`Add to cart for ${formatTk(price)}`}
              </button>
            )}
          </div>
        </div>
      </div>
      {med.description ? <p>{med.description}</p> : null}

      {alts?.length ? (
        <section className="stack" style={{ gap: 10 }}>
          <div>
            <h2 style={{ fontSize: '1.15rem' }}><T>Same medicine, other makers</T></h2>
            <p className="muted small">
              {med.genericName} {med.strength}
              {saving > 0 ? say`, save up to ${formatTk(saving)}` : ''}
              {!med.inStock ? say(', in stock now') : ''}
            </p>
          </div>
          <div className="hscroll alt-rail">
            {alts.map((a) => (
              <div key={a.id} className="alt-cell">
                <ProductCard plain medicine={a} />
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
