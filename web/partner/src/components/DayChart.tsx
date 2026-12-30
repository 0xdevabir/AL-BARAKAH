'use client';

import { fmtDay, haptic, num, say, useLang } from '@albarakah/ui';
import { type KeyboardEvent, type PointerEvent, useState } from 'react';

export const dhakaToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
export const visits = (n: number) => say`${n} visit${n === 1 ? '' : 's'}`;
const noon = (day: string) => `${day}T12:00:00+06:00`;

/** Finished visits per day as bars. Slide a finger or the pointer along them, or use the arrow keys, to read each day. */
export function DayChart({ days }: { days: { day: string; sessions: number; ahead?: boolean }[] }) {
  useLang();
  const [at, setAt] = useState<string | null>(null);
  const top = Math.max(1, ...days.map((d) => d.sessions));
  const busiest = days.reduce((a, b) => (b.sessions > a.sessions ? b : a));
  const shown = days.find((d) => d.day === at) ?? busiest;
  const past = days.filter((d) => !d.ahead);
  const read = (i: number, tick = false) => {
    const day = past[Math.max(0, Math.min(past.length - 1, i))]?.day;
    if (!day || day === at) return;
    if (tick) haptic('light');
    setAt(day);
  };
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    read(Math.floor(((e.clientX - box.left) / box.width) * days.length), e.pointerType === 'touch');
  };
  const key = (e: KeyboardEvent) => {
    const i = past.findIndex((d) => d.day === shown.day);
    const to = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: past.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    read(to);
  };
  return (
    <div>
      <p className="chart-read" aria-live="polite">
        {at || busiest.sessions ? <><b>{visits(shown.sessions)}</b>{at ? ', ' : ` ${say('on the busiest day,')} `}{fmtDay(noon(shown.day))}</> : say('No visits in these days yet')}
      </p>
      <div
        className="chart-plot" role="slider" tabIndex={0} aria-label={say('Day')} aria-valuemin={1} aria-valuemax={Math.max(1, past.length)}
        aria-valuenow={Math.max(1, past.findIndex((d) => d.day === shown.day) + 1)} aria-valuetext={`${fmtDay(noon(shown.day))}: ${visits(shown.sessions)}`}
        onPointerDown={point} onPointerMove={point} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setAt(null); }} onKeyDown={key}
      >
        <span className="chart-top">{num(top)}</span>
        {days.map((d, i) => (
          <span key={d.day} className="chart-day" data-on={shown.day === d.day || undefined} style={{ '--h': d.sessions / top, '--i': i } as React.CSSProperties}>
            <i />
            {days.length < 20 || i === 0 || (i + 1) % 5 === 0 ? <small>{num(Number(d.day.slice(8)))}</small> : null}
          </span>
        ))}
      </div>
    </div>
  );
}
