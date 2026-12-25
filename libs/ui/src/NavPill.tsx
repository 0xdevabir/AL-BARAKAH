'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';

const useBefore = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The highlight behind the current link of a navigation bar. It slides to the new link instead of jumping there.
 * Put it first inside the `<nav>`; it follows the link marked `aria-current="page"` (or the tab marked `aria-selected`). `at` changes when the page does.
 */
export function NavPill({ at }: { at: string }) {
  const ref = useRef<HTMLElement>(null);
  useBefore(() => {
    const pill = ref.current;
    const nav = pill?.parentElement;
    if (!pill || !nav) return;
    const place = () => {
      const on = nav.querySelector<HTMLElement>('[aria-current="page"], [aria-selected="true"]');
      pill.hidden = !on || !on.offsetWidth;
      if (!on || !on.offsetWidth) return;
      pill.style.width = `${on.offsetWidth}px`;
      pill.style.height = `${on.offsetHeight}px`;
      pill.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
    };
    place();
    // The first placing must not slide in from the corner.
    const t = requestAnimationFrame(() => pill.classList.add('ready'));
    const watch = new ResizeObserver(place);
    watch.observe(nav);
    nav.querySelectorAll('a, button').forEach((a) => watch.observe(a));
    return () => { cancelAnimationFrame(t); watch.disconnect(); };
  }, [at]);
  return <i ref={ref} className="nav-pill" aria-hidden="true" />;
}
