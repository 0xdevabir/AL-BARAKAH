'use client';

import { haptic } from '@albarakah/ui';
import { useState } from 'react';
import { Icon } from './Icon';

export const dhakaMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
export const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
export const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });

/** Back and forward through the months, up to the running one. The name slides the way you are going. */
export function MonthStep({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const [way, setWay] = useState<'back' | 'on' | null>(null);
  const go = (by: 1 | -1) => {
    haptic('light');
    setWay(by < 0 ? 'back' : 'on');
    onChange(shiftMonth(month, by));
  };
  return (
    <span className="month-step">
      <button type="button" aria-label="Previous month" onClick={() => go(-1)}><Icon name="back" size={18} /></button>
      <strong key={month} className={way ?? undefined} aria-live="polite">{monthName(month)}</strong>
      <button type="button" aria-label="Next month" disabled={month >= dhakaMonth()} onClick={() => go(1)}><Icon name="next" size={18} /></button>
    </span>
  );
}
