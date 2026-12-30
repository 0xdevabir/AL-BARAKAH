import { bnOf } from './bn.js';

export { bnNum } from './lang.js';

/**
 * One thing in Bangla and in English. Both are in the page and the style sheet shows the one that is chosen
 * (html[data-lang]), so the server's page is right from the first moment. `line` keeps it on one line beside other text.
 */
export function Bi({ bn, en, line }: { bn: React.ReactNode; en: React.ReactNode; line?: boolean }) {
  return (
    <span className={line ? 'bi bi-line' : 'bi'}>
      <span className="bi-bn" lang="bn">{bn}</span>
      <span className="bi-en" lang="en">{en}</span>
    </span>
  );
}

/** One of our phrases, written in English. For words that change, `Bi`; for plain text such as a label, `say`. */
export function T({ children, line }: { children: string; line?: boolean }) {
  const bn = bnOf(children);
  return bn ? <Bi bn={bn} en={children} line={line} /> : <>{children}</>;
}
