import { bnOf } from './bn.js';

/**
 * One thing said in both languages: Bangla first and larger, English under it. The space between them keeps the two apart
 * for screen readers and in copied text. `line` puts them side by side where there is only one line of room.
 */
export function Bi({ bn, en, line }: { bn: React.ReactNode; en: React.ReactNode; line?: boolean }) {
  return (
    <span className={line ? 'bi bi-line' : 'bi'}>
      <span className="bi-bn" lang="bn">{bn}</span>{' '}
      <span className="bi-en">{en}</span>
    </span>
  );
}

const DIGITS = '০১২৩৪৫৬৭৮৯';
/** 12 -> ১২ */
export const bnNum = (n: number | string) => String(n).replace(/\d/g, (d) => DIGITS[Number(d)]!);

/** One of our phrases, written in English and shown in both. For words that change, `Bi`. */
export function T({ children, line }: { children: string; line?: boolean }) {
  const bn = bnOf(children);
  return bn ? <Bi bn={bn} en={children} line={line} /> : <>{children}</>;
}
