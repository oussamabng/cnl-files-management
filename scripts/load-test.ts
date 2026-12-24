// Is it still fast with a large archive and many people? npm run test:load -- [documents] [people]
import { newId, tx } from "../server/db/query.ts";
import { send, start } from "../tests/server/helpers.ts";

const documents = Number(process.argv[2] ?? 100_000);
const people = Number(process.argv[3] ?? 50);
const SECONDS = 15;
const SUBJECTS = [
  "Mainlevée d'hypothèque",
  "Convention de financement",
  "Recouvrement de créances",
  "Marché de travaux",
  "Délégation de signature",
  "Livret foncier",
  "Taux bonifié",
  "Contentieux locatif",
];
const pick = <T>(list: T[], i: number) => list[i % list.length] as T;
const two = (n: number) => String(n).padStart(2, "0");

const a = await start();
await a.setup();
const { db } = a.app;
const now = new Date().toISOString();
const folders = Array.from({ length: 500 }, newId);
const keywords = Array.from({ length: 300 }, newId);
let t = performance.now();
tx(db, () => {
  const folder = db.prepare("INSERT INTO folders (id, name, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  folders.forEach((id, i) => {
    folder.run(id, `Dossier ${i}`, i < 25 ? null : pick(folders, i % 25), now, now);
  });
  const keyword = db.prepare("INSERT INTO keywords (id, name) VALUES (?, ?)");
  keywords.forEach((id, i) => {
    keyword.run(id, `Mot-clé ${i}`);
  });
  const file = db.prepare("INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  const tag = db.prepare("INSERT INTO file_keywords VALUES (?, ?)");
  for (let i = 0; i < documents; i++) {
    const id = newId();
    const [y, m, d] = [2005 + (i % 21), 1 + (i % 12), 1 + (i % 28)];
    const name = `${i}.${two(d)}.${two(m)}.${y}.${pick(["DGAJ", "DGF", "DGRH"], i)}.${pick(["MF", "MHUV"], i)}.pdf`;
    file.run(
      id,
      name,
      `${pick(SUBJECTS, i)} n° ${i}`,
      pick(folders, i),
      `${y}-${two(m)}-${two(d)}`,
      null,
      `${id}.pdf`,
      250_000,
      null,
      now,
      now,
    );
    tag.run(id, pick(keywords, i));
    tag.run(id, pick(keywords, i * 7 + 1));
  }
});
const ms = (from: number) => `${Math.round(performance.now() - from).toLocaleString("fr-FR")} ms`;
console.log(`${documents.toLocaleString("fr-FR")} documents créés en ${ms(t)}`);
t = performance.now();
await a.app.search.warmUp();
console.log(`Préparation de la recherche : ${ms(t)}, mémoire ${Math.round(process.memoryUsage().rss / 1e6)} Mo`);

const QUESTIONS: [string, string][] = [
  ["Recherche d'un mot", "/api/files?q=hypotheque&limit=20"],
  ["Recherche d'un numéro", `/api/files?q=${Math.floor(documents / 2)}&limit=20`],
  ["Recherche avec faute", "/api/files?q=hipoteque&limit=20"],
  ["Dossier et ses sous-dossiers", `/api/files?folder=${folders[0]}&limit=20`],
  ["Liste complète, dernière page", `/api/files?sort=name&limit=20&offset=${documents - 20}`],
  ["Accueil (statistiques)", "/api/stats"],
  ["Arborescence", "/api/folders"],
];
for (const [label, path] of QUESTIONS) {
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const from = performance.now();
    await a.ok("GET", path);
    times.push(performance.now() - from);
  }
  times.sort((x, y) => x - y);
  console.log(
    `${label.padEnd(32)} médiane ${times[10]?.toFixed(0).padStart(4)} ms, pire ${times[19]?.toFixed(0).padStart(4)} ms`,
  );
}

// Everyone at once: a question, two seconds to read the answer, another question. Much more than in a real office.
const times: number[] = [];
let failed = 0;
const until = performance.now() + SECONDS * 1000;
const headers = { cookie: a.cookie(), "x-cnl-drive": "1" };
await Promise.all(
  Array.from({ length: people }, async (_, i) => {
    await new Promise((r) => setTimeout(r, (i * 2000) / people));
    for (let n = i; performance.now() < until; n++) {
      const from = performance.now();
      const { status } = await send(a.url + pick(QUESTIONS, n)[1], "GET", headers);
      times.push(performance.now() - from);
      if (status !== 200) failed++;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }),
);
times.sort((x, y) => x - y);
const at = (p: number) => `${times[Math.floor(times.length * p)]?.toFixed(0)} ms`;
console.log(
  `${people} personnes ensemble : ${times.length} demandes, ${failed} échec, médiane ${at(0.5)}, 95 % sous ${at(0.95)}, 99 % sous ${at(0.99)}`,
);
await a.end();
