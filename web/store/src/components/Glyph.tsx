const PATHS = {
  chat: 'M4 5.5h16v11H9.5L5 20v-3.5H4z M8 9.5h8 M8 12.5h5',
  calendar: 'M4.5 6h15v13.5h-15z M4.5 10h15 M8.5 3.5v4 M15.5 3.5v4',
  lock: 'M6 10.5h12v9H6z M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5',
  file: 'M6.5 3.5h7.5l4 4v13H6.5z M13.5 3.5V8H18 M9.5 12.5h5 M9.5 15.5h5',
  plus: 'M12 5v14 M5 12h14',
  search: 'M10.8 17a6.2 6.2 0 1 0 0-12.4 6.2 6.2 0 0 0 0 12.4z M15.4 15.4 20 20',
  rx: 'M7 19V5h5.2a3.8 3.8 0 0 1 0 7.6H7 M11.5 12.6 18 20.5 M18 13.5l-6 7',
} as const;

/** Line icons in one weight, for places that used to lean on emoji. */
export const Glyph = ({ name, size = 22 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
