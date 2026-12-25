'use client';

import { Icon } from '@albarakah/ui';
import { useEffect, useRef } from 'react';

const ROAD = 'M46 70C96 70 98 26 150 26S214 74 274 66';
/** How far along the road each step of an order is. */
const AT: Record<string, number> = { PLACED: 0.13, CONFIRMED: 0.21, PACKED: 0.3, ASSIGNED: 0.44, OUT_FOR_DELIVERY: 0.72, DELIVERED: 1 };

/** From the pharmacy to the door: the parcel travels to where the order is now, each time it moves on. */
export function OrderRoad({ status }: { status: string }) {
  const line = useRef<SVGPathElement>(null);
  const parcel = useRef<SVGGElement>(null);
  const seen = useRef(0);
  const to = AT[status] ?? 0;
  useEffect(() => {
    const path = line.current!;
    const total = path.getTotalLength();
    const put = (p: number) => {
      // The last frame can come after the page has gone.
      if (!parcel.current) return;
      const at = path.getPointAtLength(total * p);
      seen.current = p;
      path.style.strokeDasharray = `${total * p} ${total}`;
      parcel.current.setAttribute('transform', `translate(${at.x.toFixed(2)} ${at.y.toFixed(2)})`);
    };
    const from = seen.current;
    if (from === to || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return put(to);
    let raf = 0;
    let t0 = 0;
    const long = 700 + 1100 * Math.abs(to - from);
    const tick = (t: number) => {
      t0 ||= t;
      const k = Math.min(1, (t - t0) / long);
      put(from + (to - from) * (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  const riding = status === 'ASSIGNED' || status === 'OUT_FOR_DELIVERY';
  return (
    <svg className={`way${status === 'OUT_FOR_DELIVERY' ? ' going' : ''}${status === 'DELIVERED' ? ' home' : ''}`} viewBox="0 0 320 100" aria-hidden="true">
      <path className="way-base" d={ROAD} />
      <path className="way-done" ref={line} d={ROAD} strokeDasharray="0 1000" />
      <g className="way-shop">
        <path className="way-wall" d="M14 52h32v30a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4Z" />
        <path className="way-roof" d="M10 44a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4l2 8a5.3 5.3 0 0 1-10.600 0 5.300 5.300 0 0 1-10.600 0 5.300 5.300 0 0 1-10.600 0A5.300 5.300 0 0 1 8 52Z" />
        <path className="way-cross" d="M27.500 62h5v4.500H37v5h-4.500V76h-5v-4.500H23v-5h4.500Z" />
      </g>
      <g className="way-door">
        <path className="way-wall" d="M266 58 290 38l24 20v24a4 4 0 0 1-4 4h-40a4 4 0 0 1-4-4Z" />
        <path className="way-leaf" d="M284 86V70a6 6 0 0 1 12 0v16Z" />
      </g>
      <g ref={parcel} transform="translate(46 70)">
        <g className="way-parcel">
          <circle r="17" />
          <svg x="-10" y="-10" width="20" height="20" overflow="visible"><Icon name={status === 'DELIVERED' ? 'check' : riding ? 'bike' : 'bag'} size={20} /></svg>
        </g>
      </g>
    </svg>
  );
}
