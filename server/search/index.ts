// The search index: kept in memory, rebuilt at the start, updated document by document.
// Reading it takes a few milliseconds even with 100 000 documents, and there is nothing to maintain or repair on the disk.
import { parseCote, splitExt } from "../../shared/cote.ts";
import { all, type DB, norm, run } from "../db/query.ts";
import type { FileRow } from "../db/rows.ts";
import { folderPaths } from "../db/tree.ts";
import { contains, distance, type Indexed, parseQuery } from "./query.ts";

const MONTHS = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split(" ");
/** Both ways people write a date: 12.03.2025 and 12 mars 2025. */
function dateWords(date: string | null): string {
  if (!date) return "";
  const [y = "", m = "", d = ""] = date.split("-");
  return `${d}.${m}.${y} ${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

type Source = Pick<FileRow, "id" | "name" | "objet" | "commentaire" | "folder_id" | "date_texte"> & {
  n: number;
  keywords: string | null;
};
const SELECT = `SELECT f.rowid n, f.id, f.name, f.objet, f.commentaire, f.folder_id, f.date_texte,
  (SELECT group_concat(k.name, ' ') FROM file_keywords fk JOIN keywords k ON k.id = fk.keyword_id WHERE fk.file_id = f.id) keywords FROM files f`;
/** Beyond this number of changes, reading everything again is faster. */
const MANY = 1500;
const EVERYTHING = "*";

type State = {
  items: Map<string, Indexed>;
  list: Indexed[] | null;
  paths: Map<string, string[]> | null;
  /** Last document read, while the index is being prepared. */
  after: number;
  ready: boolean;
  /** Words that exist in the documents, to correct typing mistakes. */
  vocabulary: Map<string, { shown: string; n: number }> | null;
};
const empty = (): State => ({ items: new Map(), list: null, paths: null, after: 0, ready: false, vocabulary: null });

export class SearchIndex {
  private readonly db: DB;
  private state = empty();
  private otherWriters: unknown;

  constructor(db: DB) {
    this.db = db;
    this.otherWriters = this.dataVersion();
    this.watch();
  }

  /** Changes when another program (the import from the command line) wrote to the database. */
  private dataVersion = () => this.db.pragma("data_version", { simple: true });

  /**
   * The database itself notes which documents changed, whatever part of the program did it.
   * "*" means a folder or a keyword was renamed: everything is read again.
   */
  private watch() {
    const note = (name: string, when: string, id: string) =>
      `CREATE TEMP TRIGGER watch_${name} AFTER ${when} BEGIN INSERT INTO search_dirty VALUES (${id}); END;`;
    this.db.exec(`CREATE TEMP TABLE search_dirty (id TEXT NOT NULL);
      ${note("add", "INSERT ON main.files", "new.id")}
      ${note("edit", "UPDATE OF name, objet, commentaire, folder_id, date_texte ON main.files", "new.id")}
      ${note("remove", "DELETE ON main.files", "old.id")}
      ${note("tag", "INSERT ON main.file_keywords", "new.file_id")}
      ${note("untag", "DELETE ON main.file_keywords", "old.file_id")}
      ${note("keyword", "UPDATE OF name ON main.keywords", `'${EVERYTHING}'`)}
      ${note("folder", "UPDATE OF name, parent_id ON main.folders", `'${EVERYTHING}'`)}`);
  }

  private put(rows: Source[]) {
    this.state.paths ??= folderPaths(this.db);
    for (const f of rows) {
      const keywords = norm(f.keywords);
      const folder = this.state.paths.get(f.folder_id ?? "") ?? [];
      const everything = [f.name, f.objet ?? "", f.commentaire ?? "", folder.join(" "), dateWords(f.date_texte)].join(" ");
      this.state.items.set(f.id, {
        id: f.id,
        name: norm(f.name),
        num: norm(parseCote(f.name)?.num),
        title: ` ${norm(f.objet || splitExt(f.name)[0])}`,
        keywords,
        text: `${norm(everything)} ${keywords}`,
        date: f.date_texte ?? "",
      });
    }
    this.state.list = null;
    this.state.vocabulary = null;
  }

  /** Reads the next documents; false when there are none left. */
  private step(size: number): boolean {
    const { state } = this;
    if (state.after === 0) run(this.db, "DELETE FROM search_dirty"); // about to read everything
    const rows = all<Source>(this.db, `${SELECT} WHERE f.rowid > ? ORDER BY f.rowid LIMIT ?`, state.after, size);
    this.put(rows);
    state.after = rows.at(-1)?.n ?? state.after;
    state.ready = rows.length < size;
    return !state.ready;
  }

  /** Prepares the index little by little after the start, so that the first search does not wait and nothing freezes meanwhile. */
  async warmUp(): Promise<void> {
    const { state } = this;
    while (this.db.open && this.state === state && !state.ready && this.step(250)) await new Promise((r) => setTimeout(r, 5));
  }

  /** Every document, up to date. */
  documents(): Indexed[] {
    const version = this.dataVersion();
    let changed = all<{ id: string }>(this.db, "SELECT DISTINCT id FROM search_dirty LIMIT ?", MANY).map((r) => r.id);
    if (version !== this.otherWriters || changed.length === MANY || changed.includes(EVERYTHING)) {
      this.otherWriters = version;
      this.state = empty();
      changed = [];
    }
    while (!this.state.ready && this.step(5000));
    if (changed.length) {
      run(this.db, "DELETE FROM search_dirty");
      this.state.paths = null; // a folder may have been added
      for (const id of changed) this.state.items.delete(id);
      this.put(all<Source>(this.db, `${SELECT} WHERE f.id IN (SELECT value FROM json_each(?))`, JSON.stringify(changed)));
    }
    this.state.list ??= [...this.state.items.values()];
    return this.state.list;
  }

  /** The documents that contain every word. */
  matching = (words: string[]) => this.documents().filter((f) => words.every((w) => contains(f, w)));

  private words() {
    if (this.state.vocabulary) return this.state.vocabulary;
    const vocabulary = new Map<string, { shown: string; n: number }>();
    const texts = all<{ t: string }>(
      this.db,
      `SELECT objet t FROM files WHERE objet IS NOT NULL UNION ALL SELECT commentaire FROM files WHERE commentaire IS NOT NULL
        UNION ALL SELECT name FROM keywords UNION ALL SELECT name FROM folders`,
    );
    for (const { t } of texts)
      for (const shown of t.toLowerCase().split(/[^\p{L}]+/u)) {
        if (shown.length < 4) continue;
        const key = norm(shown);
        const known = vocabulary.get(key);
        if (known) known.n++;
        else vocabulary.set(key, { shown, n: 1 });
      }
    this.state.vocabulary = vocabulary;
    return vocabulary;
  }

  private closest(word: string): string | null {
    const max = word.length < 6 ? 1 : word.length < 9 ? 2 : 3;
    let best: { shown: string; d: number; n: number } | null = null;
    for (const [key, { shown, n }] of this.words()) {
      const d = Math.min(distance(word, key, max), key.endsWith("s") ? distance(word, key.slice(0, -1), max) : max + 1);
      if (d <= max && (!best || d < best.d || (d === best.d && n > best.n))) best = { shown, d, n };
    }
    return best?.shown ?? null;
  }

  /** "hipoteque" → "hypothèque", from the words that really exist in the documents. Null when nothing is close. */
  suggestion(words: string[]): string | null {
    const documents = this.documents();
    const out: string[] = [];
    let corrected = false;
    for (const w of words) {
      if (documents.some((f) => contains(f, w))) {
        out.push(this.words().get(w)?.shown ?? w);
        continue;
      }
      const better = w.length < 4 || /\d/.test(w) ? null : this.closest(w);
      if (!better) return null;
      out.push(better);
      corrected = true;
    }
    const text = out.join(" ");
    return corrected && this.matching(parseQuery(text)).length ? text : null;
  }
}
