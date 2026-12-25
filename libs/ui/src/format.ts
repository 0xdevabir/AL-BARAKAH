const dhaka = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', ...opts });

const timeFmt = dhaka({ hour: 'numeric', minute: '2-digit', hour12: true });
const dayFmt = dhaka({ weekday: 'short', day: 'numeric', month: 'short' });
const dateFmt = dhaka({ day: 'numeric', month: 'long', year: 'numeric' });
const shortDayFmt = dhaka({ day: 'numeric', month: 'short' });
const spanFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true });
const weekdayFmt = dhaka({ weekday: 'short' });

/** Always Bangladesh time, whatever timezone the device is set to. */
export const fmtTime = (d: string | Date) => timeFmt.format(new Date(d));
export const fmtDay = (d: string | Date) => dayFmt.format(new Date(d));
/** "15 January 2027", for papers people keep: a prescription without its year says little a year on. */
export const fmtDate = (d: string | Date) => dateFmt.format(new Date(d));
export const fmtShortDay = (d: string | Date) => shortDayFmt.format(new Date(d));
export const fmtWeekday = (d: string | Date) => weekdayFmt.format(new Date(d));
export const fmtWhen = (d: string | Date) => `${fmtDay(d)}, ${fmtTime(d)}`;
export const fmtWindow = (a: string | Date, b: string | Date) => `${fmtDay(a)}, ${fmtTime(a)} – ${fmtTime(b)}`;

/** "8 – 9 am", "11 am – 12 pm": a window as people say it. */
export function fmtSpan(a: string | Date, b: string | Date) {
  const [from, to] = [a, b].map((d) => {
    const p = Object.fromEntries(spanFmt.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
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
  if (min < 1) return diff >= 0 ? 'now' : 'just now';
  if (min < 60) text = `${min} min`;
  else if (min < 48 * 60) text = `${Math.round(min / 60)} h`;
  else text = `${Math.round(min / 1440)} d`;
  return diff >= 0 ? `in ${text}` : `${text} ago`;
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
export const statusLabel = (s: string) => STATUS[s] ?? s.replaceAll('_', ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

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
  return `${n}\u00a0${n === 1 ? one : many}`;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}
