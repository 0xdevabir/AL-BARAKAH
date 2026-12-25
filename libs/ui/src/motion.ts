import type { MouseEvent } from 'react';

/**
 * Screen changes drawn by the browser's own View Transitions. Without them, or with reduced motion, the change is
 * instant. `kind` ends up as `<html data-move="…">`, and each app's stylesheet decides how that kind of move looks.
 */
let latest: ViewTransition | null = null;

/** Runs `update` between two pictures of the screen. */
export function move(kind: string, update: () => void | Promise<void>) {
  if (!('startViewTransition' in document) || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    void Promise.resolve().then(update);
    return;
  }
  const root = document.documentElement;
  root.dataset.move = kind;
  const t = document.startViewTransition(update);
  latest = t;
  // A newer move simply replaces one still running.
  t.ready.catch(() => undefined);
  const done = () => {
    if (latest === t) delete root.dataset.move;
  };
  t.finished.then(done, done);
}

/** Has the next page fade or slide in by itself, when no move could be drawn. */
export function entering(how: 'late' | 'back') {
  const root = document.documentElement;
  root.dataset.enter = how;
  setTimeout(() => delete root.dataset.enter, 700);
}

let arrived: (() => void) | null = null;
/** The shell calls this once a new page is on screen. */
export function pageShown() {
  arrived?.();
  arrived = null;
  const root = document.documentElement;
  if (root.dataset.waiting) entering('late');
  delete root.dataset.waiting;
}

/** Moves to another page. `from` is what was tapped: the new page grows out of it, and closing shrinks back there. */
export function goTo(kind: string, navigate: () => void, from?: Element | null) {
  if (from) {
    const r = from.getBoundingClientRect();
    document.documentElement.style.setProperty('--from-x', `${r.x + r.width / 2}px`);
    document.documentElement.style.setProperty('--from-y', `${r.y + r.height / 2}px`);
  }
  move(kind, () => new Promise<void>((done) => {
    arrived = done;
    // A slow page must not freeze the screen: give up the move and show that it is on its way.
    setTimeout(() => {
      if (arrived !== done) return;
      arrived = null;
      const root = document.documentElement;
      root.dataset.waiting = '1';
      setTimeout(() => delete root.dataset.waiting, 10_000);
      latest?.skipTransition();
      done();
    }, 900);
    navigate();
  }));
}

/** For links: moves with motion, but still opens a new tab when that is what was asked for. */
export const glide = (kind: string, navigate: () => void, before?: (el: HTMLElement) => void) => (e: MouseEvent<HTMLElement>) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  before?.(e.currentTarget);
  goTo(kind, navigate, e.currentTarget);
};
