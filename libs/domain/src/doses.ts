import { DHAKA_OFFSET_MS, dhakaDayStart } from './schedule.js';

const DAY = 86_400_000;
export const DOSE_PARTS = ['MORNING', 'NOON', 'EVENING', 'NIGHT'] as const;
export type DosePart = (typeof DOSE_PARTS)[number];
/** Minutes after midnight in Bangladesh, one per part of the day. */
export type DoseTimes = Record<DosePart, number>;
export const DEFAULT_DOSE_TIMES: DoseTimes = { MORNING: 8 * 60, NOON: 14 * 60, EVENING: 18 * 60, NIGHT: 21 * 60 };
/** A line with no number of days written still gets a plan, for this long. */
export const OPEN_COURSE_DAYS = 30;

export interface DoseLine { medicine: string; dose: string; frequency: string; days: number; instructions: string }
export interface Dose { medicine: string; dose: string; instructions: string; amount: string }
export interface DoseSlot { key: string; part: DosePart; at: Date; doses: Dose[] }

/** "1+0+1" → morning 1, night 1. Two numbers are morning and night, four add an evening. Anything else has no set time. */
export function dosesByPart(frequency: string | null | undefined): { part: DosePart; amount: string }[] {
  const amounts = (frequency ?? '').split('+').map((p) => p.trim());
  const parts: DosePart[] | null =
    amounts.length === 2 ? ['MORNING', 'NIGHT'] : amounts.length === 3 ? ['MORNING', 'NOON', 'NIGHT'] : amounts.length === 4 ? [...DOSE_PARTS] : null;
  if (!parts || amounts.some((a) => a !== '½' && !/^\d+(\.\d+)?$/.test(a))) return [];
  return parts.map((part, i) => ({ part, amount: amounts[i]! })).filter((d) => d.amount === '½' || Number(d.amount) > 0);
}

const courseEnd = (days: number, writtenAt: Date) => new Date(writtenAt.getTime() + (days || OPEN_COURSE_DAYS) * DAY);

/**
 * What to take on the Bangladesh day that contains `day`. Each medicine starts at the first dose time after the
 * prescription was written and runs for exactly its number of days, so 1+0+1 for 5 days is always 10 doses.
 */
export function dosesOn(lines: DoseLine[], writtenAt: Date, day: Date, times: DoseTimes = DEFAULT_DOSE_TIMES): DoseSlot[] {
  const start = dhakaDayStart(day);
  const key = new Date(start + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
  return DOSE_PARTS.map((part) => {
    const at = new Date(start + times[part] * 60_000);
    const doses = lines.flatMap((l) => {
      const hit = at > writtenAt && at <= courseEnd(l.days, writtenAt) && dosesByPart(l.frequency).find((d) => d.part === part);
      return hit ? [{ medicine: l.medicine, dose: l.dose, instructions: l.instructions, amount: hit.amount }] : [];
    });
    return { key: `${key}.${part}`, part, at, doses };
  }).filter((s) => s.doses.length).sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** When the last timed medicine finishes; null when nothing on the prescription has a set time. */
export function dosesEnd(lines: DoseLine[], writtenAt: Date): Date | null {
  const ends = lines.filter((l) => dosesByPart(l.frequency).length).map((l) => courseEnd(l.days, writtenAt).getTime());
  return ends.length ? new Date(Math.max(...ends)) : null;
}
