'use client';

import { useEffect, useRef, useState } from 'react';

/** A number that runs up to its value once, when it first appears (`still` skips that). Later changes run from the old value. */
export function Count({ to, format = String, still }: { to: number; format?: (n: number) => string; still?: boolean }) {
  const [n, setN] = useState(still ? to : 0);
  const from = useRef(still ? to : 0);
  useEffect(() => {
    const a = from.current;
    from.current = to;
    if (a === to || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return setN(to);
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / 800));
      setN(p === 1 ? to : Math.round(a + (to - a) * (1 - (1 - p) ** 4)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Stopping early must still leave the true number on screen next time.
    return () => { cancelAnimationFrame(raf); from.current = a; };
  }, [to]);
  return <span className="tnum"><span aria-hidden="true">{format(n)}</span><span className="sr-only">{format(to)}</span></span>;
}
