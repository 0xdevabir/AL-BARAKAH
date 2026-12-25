'use client';

import { Icon } from '@albarakah/ui';

export function Stepper({
  qty,
  label,
  onChange,
}: {
  qty: number;
  label: string;
  onChange: (qty: number) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button type="button" className="btn small" aria-label={qty === 1 ? `Remove ${label}` : `Fewer ${label}`} onClick={() => onChange(qty - 1)}>
        <Icon name={qty === 1 ? 'trash' : 'minus'} size={18} />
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
