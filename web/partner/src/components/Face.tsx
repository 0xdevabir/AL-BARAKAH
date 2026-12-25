/** A person as a round token: their picture, else their initial, else a plain figure. */
export function Face({ name, photo, className = '', style }: { name?: string | null; photo?: string | null; className?: string; style?: React.CSSProperties }) {
  const initial = (name ?? '').trim().replace(/^(dr|prof)\.?\s+/i, '').slice(0, 1).toUpperCase();
  return (
    <span className={`face ${className}`} style={style} aria-hidden="true">
      {photo
        // eslint-disable-next-line @next/next/no-img-element -- local or short-lived signed link
        ? <img src={photo} alt="" />
        : initial
          ? <b key={initial}>{initial}</b>
          : <svg viewBox="0 0 24 24"><circle cx="12" cy="8.4" r="3.9" /><path d="M4.6 20.4a7.4 7.4 0 0 1 14.8 0" /></svg>}
    </span>
  );
}

export const Stethoscope = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5V8a4.5 4.5 0 0 0 9 0V3.5M9.5 12.5V15a5 5 0 0 0 10 0v-2" /><circle cx="19.5" cy="11" r="2" /></svg>
);

/** Draws itself when it appears. */
export const Tick = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`tick ${className}`}><path pathLength={1} d="m5.5 12.5 4.3 4.3 8.7-9.3" /></svg>
);
