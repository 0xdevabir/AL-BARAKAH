/** Six boxes for a code sent by SMS or shown by an authenticator app. One real input lies over them, so paste and autofill just work. */
export function CodeBoxes({ value, onChange, inputRef, autoFocus, bad }: { value: string; onChange: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>; autoFocus?: boolean; bad?: boolean }) {
  return (
    <span className={`code-boxes${bad ? ' bad' : ''}`}>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        aria-invalid={bad || undefined}
      />
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} aria-hidden="true" className={i === Math.min(value.length, 5) ? 'next' : undefined}>{value[i] ? <b>{value[i]}</b> : null}</i>
      ))}
    </span>
  );
}
