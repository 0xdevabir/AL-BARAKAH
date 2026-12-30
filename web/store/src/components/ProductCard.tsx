'use client';

import { formatTk, glide, haptic, Link, say, T, useLang } from '@albarakah/ui';
import { pieceNoun } from '@albarakah/domain';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { cart, type Medicine } from '@/lib/cart';
import { openedMedicine, openMedicine } from '@/lib/opened';
import { FormGlyph } from './FormGlyph';
import { Stepper } from './Stepper';
import { lineFor, UnitToggle, useUnit } from './UnitToggle';

/** "30' pack" and "30 tablets" → "30 per pack"; "60 ml" stays as it is; single packs say nothing. */
function packLabel(pack?: string) {
  const [, n, rest = ''] = /^(\d+)\s*(.*)$/.exec(pack?.trim() ?? '') ?? [];
  if (/^(ml|l|g|gm|mg|kg)\b/i.test(rest)) return `${n} ${rest}`;
  return Number(n) > 1 ? say`${n} per pack` : '';
}

/** `plain` is for cards already on a medicine's page: only one picture can travel at a time. */
export function ProductCard({ medicine, plain }: { medicine: Medicine; plain?: boolean }) {
  useLang();
  const router = useRouter();
  const [here] = useState(() => !plain && typeof window !== 'undefined' && openedMedicine()?.id === medicine.id);
  const href = `/medicine/${medicine.slug}`;
  const { unit, setUnit, canChoose } = useUnit(medicine);
  const qty = useSyncExternalStore(
    (cb) => cart.subscribe(cb),
    () => cart.qtyOf(medicine.id, unit),
    () => 0,
  );
  const [photoFailed, setPhotoFailed] = useState(false);
  const form = medicine.form?.trim() || '';
  const detail = [form && say(form), medicine.strength?.trim(), packLabel(medicine.packSize)].filter(Boolean).join(', ');
  const generic = medicine.genericName?.trim();
  const loose = unit === 'PIECE';
  const available = loose ? medicine.looseInStock : medicine.inStock;
  const label = loose ? `${medicine.name} ${pieceNoun(medicine.form, 2)}` : medicine.name;

  return (
    <article className={here ? 'product here' : 'product'} data-in-cart={qty > 0}>
      <Link href={href} className="body" onClick={plain ? undefined : glide('medicine', () => router.push(href), (el) => openMedicine(medicine, el))}>
        <span className="shot">
          {medicine.imageUrl && !photoFailed ? (
            <img
              src={medicine.imageUrl}
              alt=""
              width={160}
              height={160}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <FormGlyph form={medicine.form} />
          )}
          {medicine.isRx ? (
            <span className="product-rx" title={say('Prescription needed')}>
              {say('Rx')}
            </span>
          ) : null}
        </span>
        <span className="text">
          <strong className="name">{medicine.name}</strong>
          {generic ? <span className="generic">{generic}</span> : null}
          {detail ? <span className="muted meta">{detail}</span> : null}
        </span>
      </Link>
      <div className="foot">
        {canChoose ? <UnitToggle short medicine={medicine} unit={unit} onChange={setUnit} /> : null}
        <span className="price mono">
          {formatTk(loose ? medicine.piecePricePoisha : medicine.pricePoisha)}
        </span>
        {!available ? (
          <span className="chip off"><T>Out of stock</T></span>
        ) : qty ? (
          <Stepper qty={qty} label={label} onChange={(q) => cart.setQty(medicine.id, q, unit)} />
        ) : (
          <button
            type="button"
            className="btn small primary product-add"
            onClick={() => {
              haptic('light');
              cart.add(lineFor(medicine, unit));
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <T>Add</T>
            <span className="sr-only"> {label}</span>
          </button>
        )}
      </div>
    </article>
  );
}
