import * as motion from '@albarakah/ui';

/** The portal's own kinds of move; `kiosk.css` decides how each one looks. */
export type Move = 'next' | 'back' | 'keep' | 'open' | 'close' | 'away' | 'join' | 'lanes' | 'person';

export const move: (kind: Move, update: () => void | Promise<void>) => void = motion.move;
export const goTo: (kind: Move, navigate: () => void, from?: Element | null) => void = motion.goTo;
export const glide: (kind: Move, ...rest: Parameters<typeof motion.glide> extends [string, ...infer R] ? R : never) => ReturnType<typeof motion.glide> = motion.glide;
export { pageShown } from '@albarakah/ui';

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
