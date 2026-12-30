'use client';

import { T } from './Bi.js';
import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { haptic } from './feedback.js';

/** iOS segmented control: the white thumb slides between options instead of jumping. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode; badge?: number }[];
  label: string;
}) {
  useLang();
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="seg" role="radiogroup" aria-label={say(label)} style={{ '--n': options.length, '--i': index } as React.CSSProperties}>
      <span className="seg-thumb" aria-hidden="true" />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={value === o.value ? 'on' : undefined}
          onClick={() => {
            if (o.value !== value) {
              haptic();
              onChange(o.value);
            }
          }}
        >
          {typeof o.label === 'string' ? say(o.label) : o.label}
          {o.badge ? <span className="seg-badge">{o.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
