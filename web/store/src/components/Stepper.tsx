'use client';

import { Icon } from '@albarakah/ui';

export function Stepper({
  qty,
  label,
  min = 0,
  onChange,
}: {
  qty: number;
  label: string;
  /** At 0 the last tap removes the line; at 1 it can only go down to one. */
  min?: number;
  onChange: (qty: number) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="btn small" aria-label={qty === 1 && !min ? `Remove ${label}` : `Fewer ${label}`} disabled={qty <= min} onClick={() => onChange(qty - 1)}>
        <Icon name={qty === 1 && !min ? 'trash' : 'minus'} size={18} />
      </button>
      <span className="mono qty" aria-live="polite">
        <span key={qty}>{qty}</span>
      </span>
      <button type="button" className="btn small" aria-label={`More ${label}`} onClick={() => onChange(qty + 1)} disabled={qty >= 50}>
        <Icon name="plus" size={18} />
      </button>
    </div>
  );
}
