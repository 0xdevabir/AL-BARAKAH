'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';

/** One box per digit of a code. One real input lies over them, so paste and autofill just work. */
export function CodeBoxes({ value, onChange, length = 6, inputRef, autoFocus, bad, label }: { value: string; onChange: (v: string) => void; length?: number; inputRef?: React.Ref<HTMLInputElement>; autoFocus?: boolean; bad?: boolean; label?: string }) {
  useLang();
  return (
    <span className={`code-boxes${bad ? ' bad' : ''}`} style={{ '--n': length } as React.CSSProperties}>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        aria-invalid={bad || undefined}
        aria-label={label && say(label)}
      />
      {Array.from({ length }, (_, i) => (
        <i key={i} aria-hidden="true" className={i === Math.min(value.length, length - 1) ? 'next' : undefined}>{value[i] ? <b>{value[i]}</b> : null}</i>
      ))}
    </span>
  );
}
