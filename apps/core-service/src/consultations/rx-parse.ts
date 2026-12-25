import type { EPrescription } from '@albarakah/contracts';

export type CatalogueRow = { id: string; name: string; genericName: string; strength: string; isRx: boolean };

const FORM = /^(?:tab(?:let|s)?|cap(?:sule|s)?|syp|syr(?:up)?|susp(?:ension)?|inj(?:ection)?|cream|oint(?:ment)?|drops?|inh(?:aler)?|supp(?:ository)?|sachet|gel|lotion)\b[.:]?\s*/i;
const DOSE = /\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|µg|gm?|ml|iu|%)(?:\s*\/\s*\d*\s*ml)?/i;
/** 1+0+1, 1-0-1 or 1 + 1 + 1 + 1. OCR often reads 0 as O and 1 as l or I. */
const FREQ = /(?<![\w/])([0-9OolI½])\s*[+\-–]\s*([0-9OolI½])\s*[+\-–]\s*([0-9OolI½])(?:\s*[+\-–]\s*([0-9OolI½]))?(?![\w/])/;
const SPAN = /\b(\d{1,3})\s*(days?|d|weeks?|wks?|w|months?|mo?)\b/i;
const WHEN = /\b(before|after|with)\s+(?:food|meals?|eating|breakfast|lunch|dinner)\b|\b(?:empty stomach|at bed ?time|at night)\b/i;
const digit = (s: string) => (/[oO]/.test(s) ? '0' : /[lI]/.test(s) ? '1' : s);

function days(n: string, unit: string) {
  const u = unit.toLowerCase();
  return Math.min(365, Number(n) * (u.startsWith('w') ? 7 : u.startsWith('m') ? 30 : 1));
}

function frequency(line: string) {
  const m = FREQ.exec(line);
  if (m) return m.slice(1, 5).filter(Boolean).map((x) => digit(x!)).join('+');
  if (/\b(?:sos|prn|as needed|when needed)\b/i.test(line)) return 'As needed';
  if (/\b(?:tds|tid|thrice|three times|3 times)\b/i.test(line)) return '1+1+1';
  if (/\b(?:qds|qid|four times|4 times)\b/i.test(line)) return '1+1+1+1';
  if (/\b(?:bd|bid|twice|two times|2 times)\b/i.test(line)) return '1+0+1';
  if (/\b(?:od|once daily|once a day)\b/i.test(line)) return '1+0+0';
  return '';
}

/** 0 for nothing alike, 1 for the same letters. */
export function likeness(a: string, b: string) {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!x || !y) return 0;
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1));
    prev = row;
  }
  return 1 - prev[y.length]! / Math.max(x.length, y.length);
}

/**
 * The catalogue medicine a written name most likely means. Strict on purpose: many medicine names differ by a letter
 * or two, so a weak or tied match returns nothing and the doctor's own words stay.
 */
export function matchMedicine(written: string, dose: string, catalogue: CatalogueRow[]) {
  const name = written.replace(FORM, '').replace(DOSE, '').trim();
  if (name.length < 3) return null;
  let best: { m: CatalogueRow; score: number }[] = [];
  for (const m of catalogue) {
    const bare = m.name.replace(DOSE, '').trim();
    const score = likeness(name, bare);
    if (score < 0.84) continue;
    if (!best.length || score > best[0]!.score) best = [{ m, score }];
    else if (score === best[0]!.score) best.push({ m, score });
  }
  if (!best.length) return null;
  const same = new Set(best.map((b) => b.m.name.replace(DOSE, '').trim().toLowerCase()));
  if (same.size > 1) return null;
  const want = dose.replace(/\s/g, '').toLowerCase();
  const strong = want ? best.find((b) => `${b.m.name} ${b.m.strength}`.replace(/\s/g, '').toLowerCase().includes(want)) : undefined;
  // A strength that is not in stock is not the same medicine: keep the name, but do not link the product.
  return { row: (strong ?? best[0]!).m, exactStrength: !!strong || (!want && best.length === 1) };
}

/** Turns the raw text of a prescription into lines the doctor can check. Anything unclear is left out, never guessed. */
export function parseRxText(text: string, catalogue: CatalogueRow[]): EPrescription {
  const rx: EPrescription = { diagnosis: '', items: [], advice: '', followUpDays: 0 };
  const advice: string[] = [];
  let inAdvice = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (line.length < 3) continue;
    const dx = /^(?:dx|d\/x|diagnosis|c\/o|impression)\s*[:.\-–]\s*(.+)$/i.exec(line);
    if (dx) { rx.diagnosis = dx[1]!.slice(0, 300); inAdvice = false; continue; }
    const follow = /\b(?:follow[ -]?up|review|f\/u|come (?:back|again))\b/i.test(line) ? SPAN.exec(line) : null;
    if (follow) { rx.followUpDays = days(follow[1]!, follow[2]!); continue; }
    const adv = /^(?:advice|adv|advised)\s*[:.\-–]?\s*(.*)$/i.exec(line);
    if (adv) { inAdvice = true; if (adv[1]) advice.push(adv[1]); continue; }
    const body = line.replace(/^(?:rx\b\.?|[•*\-–>]|\(?\d{1,2}[.)])\s*/i, '')
      .replace(/([a-z]{3})(?=\d+(?:[.,]\d+)?\s*(?:mg|mcg|ml)\b)/i, '$1 '); // "Seclo20 mg": the reader often drops that space
    const freq = frequency(body);
    const dose = DOSE.exec(body)?.[0] ?? '';
    const cut = [FREQ.exec(body)?.index, DOSE.exec(body)?.index, SPAN.exec(body)?.index, body.search(/\s(?:[-–—|,(]|sos|prn|bd|bid|tds|tid|od|qds|qid)(?:\s|$)/i)].filter((i): i is number => i !== undefined && i > 0);
    const written = body.slice(0, cut.length ? Math.min(...cut) : undefined).replace(/[\s\-–—|,.(:]+$/, '').trim();
    const hit = matchMedicine(written, dose, catalogue);
    const looksLikeMedicine = /[a-z]{3}/i.test(written) && (!!hit || (FORM.test(body) && written.length > 3) || (!!freq && !!dose) || (!!freq && FREQ.test(body)));
    if (looksLikeMedicine && rx.items.length < 20) {
      inAdvice = false;
      const span = SPAN.exec(body.replace(DOSE, ''));
      rx.items.push({
        medicine: (hit?.exactStrength ? hit.row.name : written.replace(FORM, '')).slice(0, 160),
        ...(hit?.exactStrength && !hit.row.isRx ? { medicineId: hit.row.id } : {}),
        dose: dose.replace(/\s+/g, ' ').slice(0, 60), frequency: freq,
        days: span ? days(span[1]!, span[2]!) : 0,
        instructions: WHEN.exec(body)?.[0] ?? '',
      });
    } else if (inAdvice) advice.push(line);
  }
  rx.advice = advice.join('\n').slice(0, 1000);
  return rx;
}
