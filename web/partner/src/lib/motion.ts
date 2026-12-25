/** Screen changes drawn by the browser's own View Transitions. Without them, or with reduced motion, the change is instant. */
export type Move = 'next' | 'back' | 'keep' | 'open' | 'close' | 'away' | 'join' | 'lanes' | 'person';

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

/** For links: moves with motion, but still opens a new tab when that is what was asked for. */
export const glide = (kind: Move, navigate: () => void, before?: (el: HTMLElement) => void) => (e: React.MouseEvent<HTMLElement>) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  before?.(e.currentTarget);
  goTo(kind, navigate, e.currentTarget);
};

/** The person last opened from a list, so their record can draw at once and their face can fly back to the same row. */
interface Known { id: string; name: string; photoUrl: string | null }
let known: Known | null = null;
export const knownPerson = () => known;
/** Marks the tapped row's face as the one that travels. */
export function openPerson(p: Known, row: HTMLElement) {
  known = { id: p.id, name: p.name, photoUrl: p.photoUrl };
  document.querySelector('.person-face.here')?.classList.remove('here');
  row.closest('li')?.querySelector('.person-face')?.classList.add('here');
}

/** Someone the centre already knows starts a visit with their details filled in. Read once, then forgotten: the next patient must never see it. */
export interface Returning { name: string; phone: string; memberId: string; age: string; sex: 'MALE' | 'FEMALE' | 'OTHER' | null }
let returning: Returning | null = null;
export const startWith = (p: { name: string; phone: string; memberId: string | null; birthYear: number | null; sex: string }) => {
  returning = {
    name: p.name, phone: p.phone.replace(/^\+88/, ''), memberId: p.memberId ?? '',
    age: p.birthYear ? String(new Date().getFullYear() - p.birthYear) : '',
    sex: p.sex === 'MALE' || p.sex === 'FEMALE' || p.sex === 'OTHER' ? p.sex : null,
  };
};
export const whoReturned = () => returning;
export const forgetReturned = () => { returning = null; };

/** What the next screen needs to draw the patient at once, before the server has answered. Kept in memory only. */
interface Handoff { id: string; name: string; photo: string | null; code: string | null }
let hand: Handoff | null = null;
export function handOver(id: string, name: string, picture?: Blob | null, code: string | null = null) {
  if (hand?.photo) URL.revokeObjectURL(hand.photo);
  hand = { id, name, photo: picture ? URL.createObjectURL(picture) : null, code };
}
export const handedOver = (id: string) => (hand?.id === id ? hand : null);
