'use client';

import { T } from './Bi.js';
import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useEffect, useRef } from 'react';
import { haptic } from './feedback.js';
import { NavPill } from './NavPill.js';

/** A row of filters, one of them chosen. The highlight slides to the new choice, which is brought into view. */
export function Chips<T extends string>({ value, onChange, options, label }: {
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string; badge?: number; alert?: boolean }[];
  label: string;
}) {
  useLang();
  const row = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    const box = row.current;
    const on = box?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!box || !on) return;
    box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: moved.current ? 'smooth' : 'instant' });
    moved.current = true;
  }, [value]);
  return (
    <div ref={row} className="chipbar" role="tablist" aria-label={say(label)}>
      <NavPill at={`${value}|${options.map((o) => o.value).join()}`} />
      {options.map((o) => (
        <button
          key={o.value} type="button" role="tab" aria-selected={o.value === value}
          onClick={() => { if (o.value !== value) { haptic('light'); onChange(o.value); } }}
        >
          {typeof o.label === 'string' ? say(o.label) : o.label}
          {o.badge ? <span className={`badge${o.alert ? '' : ' soft'}`}>{o.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
