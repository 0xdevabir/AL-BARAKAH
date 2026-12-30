import { formatTk as takaInEnglish } from '@albarakah/domain';
import { bnOf, bnPhrase } from './bn.js';

/** One language is on screen at a time. Bangla is the default; the choice stays on the device. */
export type Lang = 'bn' | 'en';
export const LANG_KEY = 'bb-lang';

/** Runs in <head> before anything is drawn, so a person who chose English never sees the page start in Bangla. */
export const LANG_SCRIPT = `try{if(localStorage.getItem('${LANG_KEY}')==='en'){var d=document.documentElement;d.dataset.lang='en';d.lang='en'}}catch(e){}`;

let first: Lang = 'bn';
let chosen: Lang = typeof document === 'undefined' || document.documentElement.dataset.lang !== 'en' ? 'bn' : 'en';
// The language of whatever is being drawn. It starts as the server's, so the first draw in the browser matches its HTML.
let now: Lang = first;
const subs = new Set<() => void>();

export const lang = () => now;
export const chosenLang = () => chosen;
export const firstLang = () => first;
export const drawIn = (l: Lang) => { now = l; };
export const onLang = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** For a portal that exists in one language only. */
export function fixLang(l: Lang) { first = chosen = now = l; }

function show(l: Lang) {
  if (l === chosen) return;
  chosen = now = l;
  document.documentElement.dataset.lang = document.documentElement.lang = l;
  subs.forEach((f) => f());
}
export function setLang(l: Lang) {
  show(l);
  try { localStorage.setItem(LANG_KEY, l); } catch { /* storage is off: the choice lasts until the page closes */ }
}
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === LANG_KEY) show(e.newValue === 'en' ? 'en' : 'bn'); });

const DIGITS = '০১২৩৪৫৬৭৮৯';
/** 12 -> ১২ */
export const bnNum = (n: number | string) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)]!);
/** A count or an amount in the language on screen. Phone numbers, codes and strengths stay as they are printed. */
export const num = (n: number | string) => (now === 'bn' ? bnNum(n) : String(n));

const fill = (v: unknown) => (typeof v === 'number' || /^[\d.,]+$/.test(String(v)) ? bnNum(String(v)) : bnOf(String(v)) ?? String(v));

/**
 * One of our phrases as plain text in the language on screen: say('Sign out') or say`${n} doctors online`.
 * A phrase with values is looked up as "{0} doctors online". Without a Bangla form it stays in English.
 * The component that calls it also calls useLang(), so it is drawn again when the language changes.
 */
export function say(s: string | TemplateStringsArray, ...values: unknown[]): string {
  if (typeof s === 'string') return now === 'bn' ? bnPhrase(s, fill) ?? s : s;
  const bn = now === 'bn' ? bnOf(s.reduce((a, part, i) => `${a}{${i - 1}}${part}`)) : undefined;
  return bn ? bn.replace(/\{(\d)\}/g, (_, i) => fill(values[Number(i)])) : s.reduce((a, part, i) => a + String(values[i - 1]) + part);
}

/** "৳1,250" or "৳১,২৫০". */
export const formatTk = (poisha: number) => num(takaInEnglish(poisha));
