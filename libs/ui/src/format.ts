import { bnOf } from './bn.js';
import { bnNum, lang, num, say } from './lang.js';

const TZ = 'Asia/Dhaka';
const formats = new Map<string, Intl.DateTimeFormat>();
function dhaka(opts: Intl.DateTimeFormatOptions, locale = 'en-GB') {
  const k = locale + JSON.stringify(opts);
  let f = formats.get(k);
  if (!f) formats.set(k, (f = new Intl.DateTimeFormat(locale, { timeZone: TZ, ...opts })));
  return f;
}
const bnDay: Record<string, string> = { Sun: 'রবি', Mon: 'সোম', Tue: 'মঙ্গল', Wed: 'বুধ', Thu: 'বৃহস্পতি', Fri: 'শুক্র', Sat: 'শনি' };
const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];

/** The named parts of a day in Bangladesh, in the language on screen. The Bangla names are ours, so every browser and the server agree. */
export function fmtPart(d: string | Date, opts: { weekday?: 'short' | 'long'; day?: 'numeric'; month?: 'short' | 'long'; year?: 'numeric' }) {
  const at = new Date(d);
  if (lang() !== 'bn') return dhaka(opts).format(at);
  const p = Object.fromEntries(dhaka({ weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' }).formatToParts(at).map((x) => [x.type, x.value]));
  const week = opts.weekday && `${bnDay[p.weekday!]}${opts.weekday === 'long' ? 'বার' : ''}`;
  const date = [opts.day && bnNum(p.day!), opts.month && BN_MONTHS[Number(p.month) - 1], opts.year && bnNum(p.year!)].filter(Boolean).join(' ');
  return [week, date].filter(Boolean).join(', ');
}

/** Bangla says the part of the day, not am or pm. */
function clock(d: string | Date, whole = false) {
  const p = Object.fromEntries(dhaka({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  const h = Number(p.hour);
  const part = h < 4 || h >= 20 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকাল' : 'সন্ধ্যা';
  return { part, at: whole && p.minute === '00' ? `${bnNum(h % 12 || 12)}টা` : bnNum(`${h % 12 || 12}:${p.minute}`) };
}

/** Always Bangladesh time, whatever timezone the device is set to. */
export function fmtTime(d: string | Date) {
  if (lang() !== 'bn') return dhaka({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(d));
  const c = clock(d);
  return `${c.part} ${c.at}`;
}
export const fmtDay = (d: string | Date) => fmtPart(d, { weekday: 'short', day: 'numeric', month: 'short' });
/** "15 January 2027", for papers people keep: a prescription without its year says little a year on. */
export const fmtDate = (d: string | Date) => fmtPart(d, { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShortDay = (d: string | Date) => fmtPart(d, { day: 'numeric', month: 'short' });
export const fmtWeekday = (d: string | Date) => fmtPart(d, { weekday: 'short' });
export const fmtWhen = (d: string | Date) => `${fmtDay(d)}, ${fmtTime(d)}`;
export const fmtWindow = (a: string | Date, b: string | Date) => `${fmtDay(a)}, ${fmtTime(a)} – ${fmtTime(b)}`;

/** "8 – 9 am", "11 am – 12 pm": a window as people say it. */
export function fmtSpan(a: string | Date, b: string | Date) {
  if (lang() === 'bn') {
    const [x, y] = [clock(a, true), clock(b, true)];
    return `${x.part} ${x.at} – ${x.part === y.part ? '' : `${y.part} `}${y.at}`;
  }
  const [from, to] = [a, b].map((d) => {
    const p = Object.fromEntries(dhaka({ hour: 'numeric', minute: '2-digit', hour12: true }, 'en-US').formatToParts(new Date(d)).map((x) => [x.type, x.value]));
    return { at: p.minute === '00' ? p.hour : `${p.hour}:${p.minute}`, half: p.dayPeriod!.toLowerCase() };
  });
  return `${from!.at}${from!.half === to!.half ? '' : ` ${from!.half}`} – ${to!.at} ${to!.half}`;
}

/** "in 12 min", "3 h ago": for countdowns and live lists. */
export function fmtRelative(d: string | Date, now = Date.now()) {
  const diff = new Date(d).getTime() - now;
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  let text: string;
  if (min < 1) return say(diff >= 0 ? 'now' : 'just now');
  if (min < 60) text = say`${min} min`;
  else if (min < 48 * 60) text = say`${Math.round(min / 60)} h`;
  else text = say`${Math.round(min / 1440)} d`;
  return diff >= 0 ? say`in ${text}` : say`${text} ago`;
}

const STATUS: Record<string, string> = {
  PLACED: 'Placed',
  CONFIRMED: 'Confirmed',
  PACKED: 'Packed',
  ASSIGNED: 'Rider assigned',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  FAILED: 'Delivery failed',
  HOLD: 'Awaiting payment',
  COMPLETED: 'Completed',
  NO_SHOW: 'No-show',
  REFUNDED: 'Refunded',
  UNPAID: 'Unpaid',
  PENDING: 'Pending',
  PAID: 'Paid',
};
/** Human words for every enum the API sends. */
export const statusLabel = (s: string) => STATUS[s] ? say(STATUS[s]) : s.replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Colour family for a status chip. */
export function statusTone(s: string): 'ok' | 'warn' | 'off' | 'bad' | 'live' {
  if (s === 'DELIVERED' || s === 'COMPLETED' || s === 'PAID') return 'ok';
  if (s === 'CANCELLED' || s === 'REFUNDED' || s === 'NO_SHOW') return 'off';
  if (s === 'FAILED') return 'bad';
  if (s === 'OUT_FOR_DELIVERY' || s === 'ASSIGNED') return 'live';
  return 'warn';
}

export const ORDER_STEPS = ['PLACED', 'CONFIRMED', 'PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

/** "1 item", "2 items". */
export function plural(n: number, one: string, many = `${one}s`) {
  // The space does not break, so a number never ends one line with its word on the next.
  const bn = lang() === 'bn' && bnOf(`{0} ${one}`);
  return bn ? bn.replace('{0}', num(n)) : `${n}\u00a0${n === 1 ? one : many}`;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}
