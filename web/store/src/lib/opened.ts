import type { Medicine } from './cart';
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

/** The medicine last opened from a card, for the same reasons. */
let med: { medicine: Medicine; depth: number } | null = null;
export function openMedicine(medicine: Medicine, el: HTMLElement) {
  med = { medicine, depth: history.length };
  document.querySelector('.product.here')?.classList.remove('here');
  el.closest('.product')?.classList.add('here');
}
export const openedMedicine = () => med?.medicine ?? null;
/** True when the page before this one is the one the card was on. */
export const cardIsBehind = () => !!med && history.length === med.depth + 1;

/** The visit last opened from the list, so its page can show the doctor at once. */
export interface OpenedVisit { id: string; doctor: { id: string; name: string; photoUrl?: string | null; specialty: string } }
let visit: (OpenedVisit & { depth: number }) | null = null;
export function openVisit(v: OpenedVisit, el: HTMLElement) {
  visit = { ...v, depth: history.length };
  document.querySelector('.visits .here')?.classList.remove('here');
  el.classList.add('here');
}
export const openedVisit = () => visit;
export const visitsAreBehind = () => !!visit && history.length === visit.depth + 1;

/** What the patient typed before signing in. Kept in memory only: health details never go into an address. */
let note: { doctorId: string; text: string } | null = null;
export const keepNote = (doctorId: string, text: string) => { note = { doctorId, text }; };
export const noteFor = (doctorId: string) => (note?.doctorId === doctorId ? note.text : '');
