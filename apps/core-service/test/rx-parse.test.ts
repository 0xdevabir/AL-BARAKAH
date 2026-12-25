import { describe, expect, it } from 'vitest';
import { matchMedicine, parseRxText } from '../src/consultations/rx-parse.js';

const cat = [
  { id: 'napa', name: 'Napa 500 mg', genericName: 'Paracetamol', strength: '500 mg', isRx: false },
  { id: 'napax', name: 'Napa Extra 500 mg', genericName: 'Paracetamol + Caffeine', strength: '500 mg', isRx: false },
  { id: 'seclo', name: 'Seclo 20 mg', genericName: 'Omeprazole', strength: '20 mg', isRx: false },
  { id: 'zimax', name: 'Zimax 500 mg', genericName: 'Azithromycin', strength: '500 mg', isRx: true },
];

describe('reading a prescription', () => {
  it('turns lines into medicines, advice and a follow-up', () => {
    const rx = parseRxText(`Dx: Viral fever
1. Tab. Napa 500 mg 1+0+1 5 days after food
2) Cap Seclo 20mg 1-O-1 x 2 weeks before meal
Tab Zimax 500 mg once daily 3 days
Advice: Drink water
Rest at home
Follow up after 7 days`, cat);
    expect(rx.diagnosis).toBe('Viral fever');
    expect(rx.items).toHaveLength(3);
    expect(rx.items[0]).toMatchObject({ medicine: 'Napa 500 mg', medicineId: 'napa', dose: '500 mg', frequency: '1+0+1', days: 5, instructions: 'after food' });
    expect(rx.items[1]).toMatchObject({ medicineId: 'seclo', frequency: '1+0+1', days: 14 });
    expect(rx.items[2]).toMatchObject({ frequency: '1+0+0', days: 3 });
    // Prescription-only products are never linked for ordering.
    expect(rx.items[2]!.medicineId).toBeUndefined();
    expect(rx.advice).toBe('Drink water\nRest at home');
    expect(rx.followUpDays).toBe(7);
  });

  it('keeps the written words when the match is weak or the strength differs', () => {
    expect(matchMedicine('Nexa', '', cat)).toBeNull();
    expect(parseRxText('Cap. Seclo20 mg 1+0+1', []).items[0]).toMatchObject({ medicine: 'Seclo', dose: '20 mg' });
    const rx = parseRxText('Tab Napa 650 mg 1+1+1', cat);
    expect(rx.items[0]!.medicineId).toBeUndefined();
    expect(rx.items[0]!.dose).toBe('650 mg');
    expect(rx.items[0]!.medicine).not.toContain('500');
  });

  it('makes nothing out of noise', () => {
    expect(parseRxText('~~ ,, |\n\nxx\n2 4 6', cat).items).toEqual([]);
  });
});
