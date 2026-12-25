'use client';

import { fmtDay } from '@albarakah/ui';
import { useState } from 'react';

export const dhakaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
export const visits = (n: number) => `${n} visit${n === 1 ? '' : 's'}`;
const noon = (day: string) => `${day}T12:00:00+06:00`;

/** Finished visits per day as bars. Touch or point at a day to read it; nothing is hidden behind the pointer alone. */
export function DayChart({ days }: { days: { day: string; sessions: number; ahead?: boolean }[] }) {
  const [at, setAt] = useState<string | null>(null);
  const top = Math.max(1, ...days.map((d) => d.sessions));
  const busiest = days.reduce((a, b) => (b.sessions > a.sessions ? b : a));
  const shown = days.find((d) => d.day === at) ?? busiest;
  return (
    <div>
      <p className="chart-read" aria-live="polite">
        {at || busiest.sessions ? <><b>{visits(shown.sessions)}</b> {at ? 'on' : 'on the busiest day,'} {fmtDay(noon(shown.day))}</> : 'No visits in these days yet'}
      </p>
      <div className="chart-plot" onPointerLeave={() => setAt(null)}>
        <span className="chart-top">{top}</span>
        {days.map((d, i) => (
          <button
            key={d.day} type="button" disabled={d.ahead} data-on={shown.day === d.day || undefined} aria-label={`${fmtDay(noon(d.day))}: ${visits(d.sessions)}`}
            onPointerEnter={() => setAt(d.day)} onFocus={() => setAt(d.day)} onClick={() => setAt(d.day)}
            style={{ '--h': d.sessions / top, '--i': i } as React.CSSProperties}
          >
            <i />
            {days.length < 20 || i === 0 || (i + 1) % 5 === 0 ? <small>{Number(d.day.slice(8))}</small> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
