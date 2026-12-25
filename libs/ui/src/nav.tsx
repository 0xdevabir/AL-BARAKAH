'use client';

import NextLink from 'next/link';
import { usePathname, useRouter as useNextRouter } from 'next/navigation';
import { type ComponentProps, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Icon } from './Icon.js';
import { entering, goTo, pageShown } from './motion.js';

const useBefore = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** The pages behind this one, newest last, so going back to one of them moves back rather than forward. */
const trail: string[] = [];

type PageMove = 'push' | 'pop' | 'tab';

/** How the screen should move to get to `href`: null when it stays on the same page. */
function moveTo(href: string, from?: Element | null): PageMove | null {
  const to = href.split(/[?#]/)[0]!;
  const here = trail.at(-1) ?? '';
  if (!to.startsWith('/') || to === here) return null;
  if (from?.closest('nav, .side, .topbar')) return 'tab';
  if (to === '/' || here.startsWith(`${to}/`) || trail.at(-2) === to) return 'pop';
  return 'push';
}

/** Next's Link, with the page sliding in the way it does on a phone. */
export function Link({ onClick, onNavigate, ...props }: ComponentProps<typeof NextLink>) {
  const router = useNextRouter();
  const tapped = useRef<Element | null>(null);
  const { href, replace, scroll } = props;
  return (
    <NextLink
      {...props}
      onClick={(e) => {
        tapped.current = e.currentTarget;
        onClick?.(e);
      }}
      onNavigate={(e) => {
        onNavigate?.(e);
        const kind = typeof href === 'string' ? moveTo(href, tapped.current) : null;
        if (!kind) return;
        e.preventDefault();
        goTo(kind, () => router[replace ? 'replace' : 'push'](href as string, { scroll }));
      }}
    />
  );
}

/** Next's router, whose `push` moves the page. `replace` stays instant: it is for redirects nobody asked for. */
export function useRouter() {
  const router = useNextRouter();
  return useMemo(() => {
    const push: typeof router.push = (href, options) => {
      const kind = moveTo(href);
      if (kind) goTo(kind, () => router.push(href, options));
      else router.push(href, options);
    };
    return { ...router, push };
  }, [router]);
}

/** Each app's shell calls this once. It tells a move when its page has arrived and remembers the way back. */
export function usePageMotion() {
  const pathname = usePathname();
  useBefore(() => {
    if (trail.at(-2) === pathname) trail.pop();
    else if (trail.at(-1) !== pathname) trail.push(pathname);
    if (trail.length > 40) trail.shift();
    pageShown();
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;
    // From here on, content that arrives after a wait fades in; what the server sent is simply there.
    root.dataset.live = '1';
    // The browser's own back and forward: no picture can be taken in time, so the page just enters from the other side.
    const onPop = (e: PopStateEvent) => {
      if (!e.hasUAVisualTransition) entering('back');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
}

/** The capsule at the top of a deeper page: to a named page, or whatever `onClick` steps back to. */
export function Back({ href, onClick, children }: { href?: string; onClick?: (e: React.MouseEvent<HTMLElement>) => void; children: React.ReactNode }) {
  const inside = <><Icon name="back" size={18} />{children}</>;
  return href
    ? <Link className="btn small back glass" href={href} onClick={onClick}>{inside}</Link>
    : <button type="button" className="btn small back glass" onClick={onClick}>{inside}</button>;
}
