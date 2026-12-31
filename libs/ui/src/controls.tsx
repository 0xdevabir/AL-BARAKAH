'use client';

import { useLang } from './LangButton.js';
import { say } from './lang.js';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Icon, type IconName, isIcon } from './Icon.js';

/** Plain words follow the language on screen; anything already built is left alone. */
const told = (x: React.ReactNode) => (typeof x === 'string' ? say(x) : x);

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  useLang();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={say(label)}
      disabled={disabled}
      className="switch"
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

export function Skeleton({ h = 20, w = '100%', r }: { h?: number; w?: number | string; r?: number }) {
  return <span className="skel" style={{ height: h, width: w, borderRadius: r }} aria-hidden="true" />;
}

/** A grouped-list placeholder that matches the real rows, so content does not jump in. */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  useLang();
  return (
    <div className="group" aria-busy="true" aria-label={say('Loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          <div className="stack grow" style={{ gap: 8 }}>
            <Skeleton h={16} w={`${60 - (i % 3) * 12}%`} />
            <Skeleton h={12} w={`${38 + (i % 2) * 14}%`} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'list', title, children, action }: { icon?: IconName | React.ReactElement; title: React.ReactNode; children?: React.ReactNode; action?: React.ReactNode }) {
  useLang();
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">{isIcon(icon) ? <Icon name={icon} size={26} /> : icon}</span>
      <strong className="empty-title">{told(title)}</strong>
      {children ? <p>{told(children)}</p> : null}
      {action}
    </div>
  );
}

export function StatTile({ label, value, delta, hint, tone }: { label: string; value: React.ReactNode; delta?: number | null; hint?: React.ReactNode; tone?: 'warn' | 'bad' | 'ok' }) {
  useLang();
  const pctChange = delta == null ? null : Math.round(delta * 100);
  return (
    <div className={`stat${tone ? ` ${tone}` : ''}`}>
      <span className="stat-label">{say(label)}</span>
      <strong className="stat-value">{value}</strong>
      {pctChange === 0 ? (
        <span className="stat-hint">{say('Same as before')}</span>
      ) : pctChange != null ? (
        <span className={`stat-delta ${pctChange > 0 ? 'up' : 'down'}`}>
          <Icon name={pctChange > 0 ? 'up' : 'down'} size={14} />{Math.abs(pctChange)}%
        </span>
      ) : hint ? (
        <span className="stat-hint">{told(hint)}</span>
      ) : null}
    </div>
  );
}

/** The same curve drawn with `n` points. */
const resample = (ys: number[], n: number) =>
  Array.from({ length: n }, (_, i) => {
    if (!ys.length) return 0;
    const at = n < 2 ? 0 : (i * (ys.length - 1)) / (n - 1);
    const a = ys[Math.floor(at)]!;
    return a + (ys[Math.ceil(at)]! - a) * (at % 1);
  });

/** Heights that flow to their new values, so a chart bends into another range instead of being swapped. It rises from the floor at first. */
function useFlow(target: number[]) {
  const [ys, setYs] = useState<number[]>([]);
  const now = useRef<number[]>([]);
  const key = target.join();
  useEffect(() => {
    const from = resample(now.current, target.length);
    const show = (v: number[]) => { now.current = v; setYs(v); };
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(target);
    const t0 = performance.now();
    let raf = requestAnimationFrame(function tick(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 650));
      const e = 1 - (1 - p) ** 4;
      show(target.map((y, i) => from[i]! + (y - from[i]!) * e));
      if (p < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return ys.length === target.length ? ys : resample(ys, target.length);
}

/** Area chart with a hover/tap read-out. One series, so no legend is needed. */
export function AreaChart({
  points,
  format = String,
  height = 160,
  label,
}: {
  points: { x: string; y: number }[];
  format?: (n: number) => string;
  height?: number;
  label: string;
}) {
  useLang();
  const gid = useId().replace(/:/g, '');
  const [hover, setHover] = useState<number | null>(null);
  // Drawn at the width it is shown at, so a wide screen gets a longer chart and not a taller one.
  const svg = useRef<SVGSVGElement>(null);
  const [W, setW] = useState(600);
  const empty = !points.length;
  useEffect(() => {
    if (!svg.current) return;
    const o = new ResizeObserver(([e]) => { if (e && e.contentRect.width > 0) setW(Math.round(e.contentRect.width)); });
    o.observe(svg.current);
    return () => o.disconnect();
  }, [empty]);
  const H = Math.round(height * Math.min(1, Math.max(0.6, W / 600)));
  const pad = 8;
  const max = Math.max(1, ...points.map((p) => p.y));
  const ys = useFlow(points.map((p) => p.y / max));
  const coords = useMemo(
    () => points.map((p, i) => ({ x: points.length < 2 ? W / 2 : pad + (i * (W - pad * 2)) / (points.length - 1), y: H - 24 - ys[i]! * (H - 40) })),
    [points, ys, H, W],
  );
  if (!points.length) return null;
  const line = coords.map((c, i) => `${i ? 'L' : 'M'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L${coords[coords.length - 1]!.x},${H - 24} L${coords[0]!.x},${H - 24} Z`;
  const active = Math.min(hover ?? Infinity, points.length - 1);
  const ac = coords[active]!;

  return (
    <figure className="chart" aria-label={say(label)}>
      <div className="chart-read">
        <strong>{format(points[active]!.y)}</strong>
        <span className="muted small">{points[active]!.x}</span>
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={say(label)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const rel = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          coords.forEach((c, i) => {
            if (Math.abs(c.x - rel) < Math.abs(coords[best]!.x - rel)) best = i;
          });
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line x1={0} x2={W} y1={H - 24} y2={H - 24} stroke="var(--line)" />
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <line x1={ac.x} x2={ac.x} y1={8} y2={H - 24} stroke="var(--line)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        <circle cx={ac.x} cy={ac.y} r={5} fill="var(--raised)" stroke="var(--accent)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="chart-axis muted">
        <span>{points[0]!.x}</span>
        <span>{points[points.length - 1]!.x}</span>
      </div>
    </figure>
  );
}

/** Horizontal bars, labelled directly: for "top N" lists. */
export function BarList({ items, format = String }: { items: { label: string; value: number; sub?: string }[]; format?: (n: number) => string }) {
  useLang();
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="barlist">
      {items.map((i) => (
        <div key={i.label} className="barlist-row">
          <div className="barlist-track">
            <span className="barlist-fill" style={{ width: i.value ? `${Math.max(2, (i.value / max) * 100)}%` : 0 }} />
            <span className="barlist-label">{say(i.label)}{i.sub ? <small>{say(i.sub)}</small> : null}</span>
          </div>
          <span className="barlist-val mono">{format(i.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Seven small columns: a week at a glance. */
export function MiniBars({ values, labels, format = String }: { values: number[]; labels: string[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...values);
  const [on, setOn] = useState(values.length - 1);
  return (
    <div className="minibars">
      <div className="minibars-read">
        <strong>{format(values[on] ?? 0)}</strong>
        <span className="muted small">{labels[on]}</span>
      </div>
      <div className="minibars-cols">
        {values.map((v, i) => (
          <button key={i} type="button" className={`minibar${i === on ? ' on' : ''}`} onClick={() => setOn(i)} aria-label={`${labels[i]}: ${format(v)}`}>
            <span style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />
            <small>{labels[i]?.slice(0, 1)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Large title + optional trailing action, like a UINavigationBar in large-title mode. */
export function LargeTitle({ children, action, sub }: { children: React.ReactNode; action?: React.ReactNode; sub?: React.ReactNode }) {
  useLang();
  return (
    <header className="large-title">
      <div className="grow">
        <h1 className="title">{told(children)}</h1>
        {sub ? <p className="muted large-sub">{told(sub)}</p> : null}
      </div>
      {action ? <div className="large-act">{action}</div> : null}
    </header>
  );
}

export function SearchField({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  useLang();
  return (
    <label className="searchfield">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input type="search" value={value} placeholder={say(placeholder)} onChange={(e) => onChange(e.target.value)} enterKeyHint="search" />
      {value ? (
        <button type="button" aria-label={say('Clear')} onClick={() => onChange('')}>
          <Icon name="close" size={12} />
        </button>
      ) : null}
    </label>
  );
}
