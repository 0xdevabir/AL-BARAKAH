import { describe, expect, it } from 'vitest';
import { DEFAULT_DOSE_TIMES, dosesByPart, dosesEnd, dosesOn } from './index.js';

const line = (frequency: string, days = 5, medicine = 'Paracetamol') => ({ medicine, dose: '500 mg', frequency, days, instructions: 'After food' });
const DAY = 86_400_000;

describe('medicine plan', () => {
  it('reads the frequency codes doctors here write', () => {
    expect(dosesByPart('1+0+1')).toEqual([{ part: 'MORNING', amount: '1' }, { part: 'NIGHT', amount: '1' }]);
    expect(dosesByPart('½ + 0 + ½').map((d) => d.amount)).toEqual(['½', '½']);
    expect(dosesByPart('1+1+1+1').map((d) => d.part)).toEqual(['MORNING', 'NOON', 'EVENING', 'NIGHT']);
    expect(dosesByPart('1+1').map((d) => d.part)).toEqual(['MORNING', 'NIGHT']);
    for (const f of ['As needed', '', '0+0+0', '1', 'x+0+1', '1++1', null]) expect(dosesByPart(f)).toEqual([]);
  });

  it('gives every medicine exactly its course, starting at the next dose time', () => {
    // 3 pm in Dhaka: the morning and noon doses of that day have passed.
    const written = new Date('2026-12-01T09:00:00Z');
    const count = (l: ReturnType<typeof line>, times = DEFAULT_DOSE_TIMES) =>
      Array.from({ length: 40 }, (_, d) => dosesOn([l], written, new Date(written.getTime() + d * DAY), times).length).reduce((a, b) => a + b, 0);
    expect(count(line('1+0+1', 5))).toBe(10);
    expect(count(line('1+1+1', 7))).toBe(21);
    expect(count(line('1+1+1+1', 3), { MORNING: 420, NOON: 780, EVENING: 1020, NIGHT: 1320 })).toBe(12);
    expect(dosesOn([line('1+0+1')], written, written).map((s) => s.key)).toEqual(['2026-12-01.NIGHT']);
  });

  it('uses the Bangladesh day, and groups medicines taken together', () => {
    const written = new Date('2026-12-01T09:00:00Z');
    // 1:30 am on the 3rd in Dhaka is still the 2nd in UTC.
    const day = dosesOn([line('1+0+1'), line('0+0+1', 5, 'Omeprazole'), line('As needed')], written, new Date('2026-12-02T19:30:00Z'));
    expect(day.map((s) => s.key)).toEqual(['2026-12-03.MORNING', '2026-12-03.NIGHT']);
    expect(day[1]!.doses.map((d) => d.medicine)).toEqual(['Paracetamol', 'Omeprazole']);
    expect(day[0]!.at.toISOString()).toBe('2026-12-03T02:00:00.000Z');
  });

  it('knows when the last course ends', () => {
    const written = new Date('2026-12-01T09:00:00Z');
    expect(dosesEnd([line('1+0+1', 3), line('0+0+1', 10)], written)!.getTime()).toBe(written.getTime() + 10 * DAY);
    expect(dosesEnd([line('As needed', 90)], written)).toBeNull();
  });
});
