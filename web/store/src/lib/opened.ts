import type { Doctor } from './doctors';

/** The doctor last opened from a card: the profile draws at once from it, and the picture knows which card to return to. */
interface Opened { doctor: Doctor; fee: number; depth: number }
let opened: Opened | null = null;

export function openDoctor(doctor: Doctor, fee: number, el: HTMLElement) {
  opened = { doctor, fee, depth: history.length };
  document.querySelector('.dc-card.here')?.classList.remove('here');
  el.closest('.dc-card')?.classList.add('here');
}
export const openedDoctor = () => opened;
/** True when the page before this one is the list the card was on, so going back keeps the patient's place in it. */
export const listIsBehind = () => !!opened && history.length === opened.depth + 1;

/** What the patient typed before signing in. Kept in memory only: health details never go into an address. */
let note: { doctorId: string; text: string } | null = null;
export const keepNote = (doctorId: string, text: string) => { note = { doctorId, text }; };
export const noteFor = (doctorId: string) => (note?.doctorId === doctorId ? note.text : '');
