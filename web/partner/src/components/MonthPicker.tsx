'use client';

export const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' }).slice(0, 7);
export const monthName = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
export function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <span className="month-pick">
      <button type="button" aria-label="Previous month" onClick={() => onChange(shiftMonth(value, -1))}>‹</button>
      <strong>{monthName(value)}</strong>
      <button type="button" aria-label="Next month" disabled={value >= thisMonth()} onClick={() => onChange(shiftMonth(value, 1))}>›</button>
    </span>
  );
}
