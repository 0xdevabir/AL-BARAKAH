/** Screen changes drawn by the browser's own View Transitions. Without them, or with reduced motion, the change is instant. */
export type Move = 'next' | 'back' | 'keep' | 'open' | 'close' | 'away' | 'join' | 'lanes';

let latest: ViewTransition | null = null;

/** Runs `update` between two pictures of the screen; `kiosk.css` decides how each kind of move looks. */
export function move(kind: Move, update: () => void | Promise<void>) {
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

let arrived: (() => void) | null = null;
/** The shell calls this once a new page is on screen. */
export function pageShown() {
  arrived?.();
  arrived = null;
}

/** Moves to another page. `from` is what was tapped: the new page grows out of it, and closing shrinks back there. */
export function goTo(kind: Move, navigate: () => void, from?: Element | null) {
  if (from) {
    const r = from.getBoundingClientRect();
    document.documentElement.style.setProperty('--from-x', `${r.x + r.width / 2}px`);
    document.documentElement.style.setProperty('--from-y', `${r.y + r.height / 2}px`);
  }
  move(kind, () => new Promise<void>((done) => {
    arrived = done;
    setTimeout(done, 1500); // a slow page must not freeze the screen
    navigate();
  }));
}

/** What the next screen needs to draw the patient at once, before the server has answered. Kept in memory only. */
interface Handoff { id: string; name: string; photo: string | null; code: string | null }
let hand: Handoff | null = null;
export function handOver(id: string, name: string, picture?: Blob | null, code: string | null = null) {
  if (hand?.photo) URL.revokeObjectURL(hand.photo);
  hand = { id, name, photo: picture ? URL.createObjectURL(picture) : null, code };
}
export const handedOver = (id: string) => (hand?.id === id ? hand : null);
