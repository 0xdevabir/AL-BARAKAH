'use client';

import { say, useLang, fmtPart } from '@albarakah/ui';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { move } from '@/lib/motion';

export const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
export const monthName = (m: string) => fmtPart(`${m}-01T00:00:00+06:00`, { month: 'long', year: 'numeric' });
export function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** The month being looked at. Later months slide in from the right, earlier ones from the left. */
export function useMonth() {
  const [month, set] = useState(thisMonth);
  return [month, (m: string) => move(m > month ? 'next' : 'back', () => flushSync(() => set(m)))] as const;
}

const Arrow = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  useLang();
  return (
    <span className="month-pick">
      <button type="button" aria-label={say('Previous month')} onClick={() => onChange(shiftMonth(value, -1))}><Arrow d="m14.5 6-6 6 6 6" /></button>
      <strong>{monthName(value)}</strong>
      <button type="button" aria-label={say('Next month')} disabled={value >= thisMonth()} onClick={() => onChange(shiftMonth(value, 1))}><Arrow d="m9.5 6 6 6-6 6" /></button>
    </span>
  );
}
