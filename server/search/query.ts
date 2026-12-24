// How the words people type are understood, and which answers come first.
import { norm } from "../db/query.ts";

/** One document, ready to be searched: everything in lower case, without accents. */
export type Indexed = {
  id: string;
  name: string;
  /** Registration number, "" when the name does not follow the codification. */
  num: string;
  /** Starts with a space, so that " word" means "a word that starts like this". */
  title: string;
  keywords: string;
  /** Everything that can be searched. */
  text: string;
  date: string;
};

const SMALL_WORDS = new Set(
  "a au aux avec ce ces dans de des du en et la le les ou par pour que qui sa ses son sur un une n no num numero document documents".split(
    " ",
  ),
);
const isNumber = (w: string) => /^\d+$/.test(w);
const withoutZeros = (w: string) => w.replace(/^0+(?=.)/, "");
/** Longer questions bring nothing and would keep the server busy. */
const MAX_LENGTH = 200;
const MAX_WORDS = 12;

/** "Les mainlevées d'hypothèques" → ["mainlevee", "hypotheque"]; "n° 142" → ["142"]; "12/3/2025" → ["12.03.2025"]. */
export function parseQuery(question: string | null): string[] {
  const words = norm((question ?? "").slice(0, MAX_LENGTH))
    .replace(/[«»"“”(),;!?]/g, " ")
    .split(/\s+/)
    .map((w) =>
      w
        .replace(/^(?:[cdjlmnst]|qu)'(?=.)/, "")
        .replace(/^n°/, "")
        .replace(/^[.:'-]+|[.:'-]+$/g, ""),
    )
    .filter(Boolean)
    // "12/03/2025" is how people write the date that appears as "12.03.2025" in the name.
    .map((w) =>
      /^\d{1,2}[/.-]\d{1,2}([/.-]\d{4})?$/.test(w)
        ? w
            .split(/[/.-]/)
            .map((n) => n.padStart(2, "0"))
            .join(".")
        : w,
    );
  const useful = words.filter((w) => !SMALL_WORDS.has(w));
  const singular = (w: string) => (/^[a-z-]{4,}[sx]$/.test(w) ? w.slice(0, -1) : w);
  return [...new Set((useful.length ? useful : words).map(singular))].slice(0, MAX_WORDS);
}

export const contains = (f: Indexed, word: string) =>
  f.text.includes(word) || (isNumber(word) && f.num !== "" && withoutZeros(f.num) === withoutZeros(word));

/** The right number first, then the words in the title, then in the keywords, then anywhere. */
function score(f: Indexed, words: string[]): number {
  let total = 0;
  for (const w of words) {
    if (isNumber(w) && f.num) {
      if (withoutZeros(f.num) === withoutZeros(w)) total += 100;
      else if (f.num.startsWith(w) || withoutZeros(f.num).startsWith(w)) total += 40;
    }
    if (f.title.includes(` ${w}`)) total += 20;
    else if (f.title.includes(w)) total += 10;
    if (f.keywords.includes(w)) total += 8;
  }
  return total;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Best answers first; between two equal answers, the most recent document. */
export const ranked = (found: Indexed[], words: string[]) =>
  found
    .map((f) => ({ f, s: score(f, words) }))
    .sort((x, y) => y.s - x.s || compare(y.f.date, x.f.date) || compare(x.f.name, y.f.name))
    .map((x) => x.f);

/** Number of letters to change, add, remove or swap; stops counting after `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const change = (last[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      let best = Math.min((last[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, change);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, (beforeLast[j - 2] ?? 0) + 1);
      row.push(best);
    }
    if (Math.min(...row) > max) return max + 1;
    beforeLast = last;
    last = row;
  }
  return last[b.length] ?? max + 1;
}
