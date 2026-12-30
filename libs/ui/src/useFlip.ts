'use client';

import { T } from './Bi.js';
import { useEffect, useLayoutEffect, useRef } from 'react';

const useBefore = typeof window === 'undefined' ? useEffect : useLayoutEffect;
interface Spot { x: number; y: number; w: number; el: HTMLElement }

const spotsOf = (box: HTMLElement) => {
  const spots = new Map<string, Spot>();
  for (const el of Array.from(box.children)) {
    if (el instanceof HTMLElement && el.dataset.k) spots.set(el.dataset.k, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, el });
  }
  return spots;
};

/**
 * Motion for a list whose rows come, go and change places: rows slide to their new spot, a new one grows in and a
 * removed one fades where it stood. Give the list this ref and `position: relative`, and each row a `data-k`.
 * It works inside sheets and never blocks a tap, unlike a move of the whole screen.
 */
export function useFlip<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const last = useRef<Map<string, Spot> | null>(null);
  const seen = useRef<T | null>(null);
  const watch = useRef<ResizeObserver | null>(null);

  useBefore(() => {
    const list = box.current;
    if (!list) {
      last.current = null;
      return;
    }
    // Another list in the same place (the next day, say) starts afresh.
    const was = seen.current === list ? last.current : null;
    seen.current = list;
    const now = spotsOf(list);
    last.current = now;
    // Rows that open and close change the spots between two renders, so follow their sizes too.
    watch.current ??= new ResizeObserver(() => {
      if (box.current) last.current = spotsOf(box.current);
    });
    watch.current.disconnect();
    now.forEach((s) => watch.current?.observe(s.el));

    if (!was || [...was.keys()].join() === [...now.keys()].join()) return;
    if (document.hidden || document.documentElement.dataset.move || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    now.forEach((s, k) => {
      const old = was.get(k);
      if (!old) {
        s.el.animate([{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
        return;
      }
      // A row caught halfway through an earlier slide carries on from where it is.
      const at = new DOMMatrixReadOnly(getComputedStyle(s.el).transform);
      const dx = old.x + at.m41 - s.x;
      const dy = old.y + at.m42 - s.y;
      if (Math.abs(dx) + Math.abs(dy) > 1) {
        s.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      }
    });
    was.forEach((s, k) => {
      if (now.has(k)) return;
      const ghost = s.el.cloneNode(true) as HTMLElement;
      delete ghost.dataset.k;
      ghost.inert = true;
      ghost.ariaHidden = 'true';
      Object.assign(ghost.style, { position: 'absolute', left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, margin: '0', animation: 'none', pointerEvents: 'none', viewTransitionName: 'none' });
      list.append(ghost);
      const end = () => ghost.remove();
      ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], { duration: 220, easing: 'ease-in', fill: 'forwards' }).finished.then(end, end);
    });
  });
  useEffect(() => () => {
    watch.current?.disconnect();
    watch.current = null;
  }, []);
  return box;
}
