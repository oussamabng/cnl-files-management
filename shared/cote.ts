// Codification: N°.JJ.MM.AAAA.DirectionGénérale.Ministère
export type Cote = { num: string; d: string; m: string; y: string; dg: string; min: string };

const KNOWN_EXT =
  /^\.(pdf|docx?|xlsx?|pptx?|txt|rtf|odt|ods|csv|jpe?g|png|gif|webp|bmp|tiff?|zip|rar|7z|msg|eml|html?|mp[34]|wav|webm|ogg|json|xml|svg)$/i;

export function splitExt(name: string): [string, string] {
  const m = /^(.+)(\.[A-Za-z0-9]{1,5})$/.exec(name);
  if (!m) return [name, ""];
  // ".MHUV" at the end of a code without extension is a ministry, not a file type.
  if (!KNOWN_EXT.test(m[2]) && parseBase(name)) return [name, ""];
  return [m[1], m[2]];
}

function parseBase(base: string): Cote | null {
  const m = /^([^.\s][^.]*)\.(\d{1,2})\.(\d{1,2})\.(\d{4})\.([^.]+)\.([^.]+)$/.exec(base.trim());
  if (!m) return null;
  const c = { num: m[1].trim(), d: m[2].padStart(2, "0"), m: m[3].padStart(2, "0"), y: m[4], dg: m[5].trim(), min: m[6].trim() };
  return validDate(c.y, c.m, c.d) ? c : null;
}

export const parseCote = (name: string): Cote | null => parseBase(splitExt(name)[0]);

export function validDate(y: string, m: string, d: string): boolean {
  if (!/^\d{4}$/.test(y) || !/^\d{1,2}$/.test(m) || !/^\d{1,2}$/.test(d)) return false;
  const t = new Date(Date.UTC(+y, +m - 1, +d));
  return +y >= 1900 && t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d;
}

export const joinCote = (c: Cote) => [c.num, c.d, c.m, c.y, c.dg, c.min].join(".");
export const coteDate = (c: Cote) => `${c.y}-${c.m}-${c.d}`;

// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what must be refused
export const BAD_NAME_CHARS = /[\\/:*?"<>|\x00-\x1f]/;
