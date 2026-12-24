import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { daysAgo, now, run, tx } from "../../server/db/query.ts";
import { type Any, type Server, withServer } from "./helpers.ts";

const stored = (a: Server) => readdirSync(join(a.dir, "documents")).length;
const names = async (a: Server, query: string) =>
  (await a.ok("GET", `/api/files?${query}`)).items.map((f: Any) => f.name.slice(0, 4));

test(
  "ajout, recherche, et/ou, modification, suppression",
  withServer(async (a) => {
    const avis = await a.ok("POST", "/api/folders", { name: "Avis juridiques" });
    const y25 = await a.ok("POST", "/api/folders", { name: "2025", parentId: avis.id });
    const juridique = await a.ok("POST", "/api/themes", { name: "Juridique" });
    const cont = await a.ok("POST", "/api/themes", { name: "Contentieux", parentId: juridique.id });
    const hyp = await a.ok("POST", "/api/keywords", { name: "Hypothèque", themeIds: [juridique.id] });
    const rec = await a.ok("POST", "/api/keywords", { name: "Recouvrement", themeIds: [cont.id] });

    const first = await a.add({
      name: "0142.12.03.2025.DGAJ.MF.pdf",
      objet: "Mainlevée après remboursement",
      folderId: y25.id,
      date: "2025-03-12",
      keywordIds: [hyp.id],
      themeIds: [juridique.id],
    });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    await a.add({
      name: "0163.05.06.2025.DGAJ.MJ.pdf",
      folderId: y25.id,
      date: "2025-06-05",
      keywordIds: [hyp.id, rec.id],
      themeIds: [cont.id],
    });
    await a.add({ name: "Note interne.docx", date: "2024-01-02", commentaire: "Œuvre l'été" });

    assert.equal((await a.add({ name: "0142.12.03.2025.DGAJ.MF.pdf", folderId: y25.id })).status, 409, "doublon refusé");
    assert.equal((await a.add({ name: "a/b.pdf" })).status, 400);
    assert.equal((await a.add({ name: "x.pdf", folderId: "absent" })).status, 404);
    assert.equal((await a.add({ name: "x.pdf", date: "2025-02-31" })).status, 400);
    assert.equal(stored(a), 3, "aucun fichier orphelin après un refus");

    assert.deepEqual(await names(a, "q=mainlevee"), ["0142"], "sans accent");
    assert.deepEqual(await names(a, "q=hypotheque"), ["0163", "0142"], "par mot-clé");
    assert.deepEqual(await names(a, "q=12/03/2025"), ["0142"], "par date écrite");
    assert.deepEqual(await names(a, "q=oeuvre"), ["Note"]);
    assert.deepEqual(await names(a, "q=100%25"), []);
    assert.deepEqual(await names(a, `keywords=${hyp.id},${rec.id}&mode=and`), ["0163"]);
    assert.deepEqual(await names(a, `keywords=${hyp.id},${rec.id}&mode=or`), ["0163", "0142"]);
    assert.deepEqual(await names(a, `keywords=${hyp.id}&themes=${cont.id}&mode=and`), ["0163"], "mot-clé ET groupe");
    assert.deepEqual(await names(a, `themes=${juridique.id}`), ["0163", "0142"], "avec les sous-groupes");
    assert.deepEqual(await names(a, `folder=${avis.id}`), ["0163", "0142"], "avec les sous-dossiers");
    assert.deepEqual(await names(a, "from=2025-03-12&to=2025-03-12"), ["0142"]);
    assert.deepEqual(await names(a, "noKeyword=1"), ["Note"]);
    assert.deepEqual(await names(a, "sort=constructor"), ["0163", "0142", "Note"], "un tri inconnu est ignoré");
    assert.deepEqual(await a.ok("GET", "/api/files/years"), ["2025", "2024"]);
    assert.deepEqual(await a.ok("GET", "/api/files/codes"), { dg: ["DGAJ"], min: ["MF", "MJ"] });

    const same = await a.ok("GET", "/api/files/check?name=0142.12.03.2025.DGAJ.MF.docx");
    assert.equal(same.same.name, "0142.12.03.2025.DGAJ.MF.pdf");
    const number = await a.ok("GET", "/api/files/check?name=0142.30.09.2025.DGF.MF.pdf");
    assert.equal(number.number.name, "0142.12.03.2025.DGAJ.MF.pdf");

    const { id } = first.data;
    assert.equal((await a.call("GET", `/api/files/${id}/content`)).data.toString(), "contenu 0142.12.03.2025.DGAJ.MF.pdf");
    const part = await a.call("GET", `/api/files/${id}/content`, undefined, { headers: { range: "bytes=0-3" } });
    assert.deepEqual([part.status, part.data.toString()], [206, "cont"]);
    assert.equal((await a.call("GET", `/api/files/${id}/content`, undefined, { headers: { range: "bytes=900-" } })).status, 416);
    assert.match(
      (await a.call("GET", `/api/files/${id}/content?download=1`)).headers["content-disposition"] ?? "",
      /^attachment/,
    );

    const changed = await a.ok("PUT", `/api/files/${id}`, { name: "0143.12.03.2025.DGAJ.MF", keywordIds: [], themeIds: [] });
    assert.equal(changed.name, "0143.12.03.2025.DGAJ.MF.pdf", "l'extension est gardée");
    assert.equal((await a.call("DELETE", `/api/folders/${y25.id}`)).status, 400, "dossier non vide");
    assert.equal(
      (await a.call("PUT", `/api/folders/${avis.id}`, { name: "Avis", parentId: y25.id })).status,
      400,
      "pas dans lui-même",
    );
    assert.equal(
      (await a.call("POST", "/api/folders", { name: "AVIS JURIDIQUES" })).status,
      409,
      "même nom sans regarder la casse",
    );
    assert.equal((await a.call("DELETE", `/api/themes/${cont.id}`)).status, 400);
    assert.equal((await a.ok("GET", "/api/folders")).find((f: Any) => f.id === avis.id).files, 1);
    await a.ok("DELETE", `/api/files/${id}`);
    assert.equal(stored(a), 3, "gardé dans la corbeille");
    await a.ok("DELETE", "/api/trash");
    assert.equal(stored(a), 2);
  }),
);

test(
  "un long commentaire en arabe et un fichier vide sont acceptés",
  withServer(async (a) => {
    const commentaire = "ملاحظة ".repeat(570).trim();
    const added = await a.add({ name: "مراسلة رقم 12.txt", commentaire, objet: "رسالة ".repeat(49).trim() }, "");
    assert.equal(added.status, 200, JSON.stringify(added.data));
    assert.equal(added.data.commentaire, commentaire);
    assert.equal((await a.call("GET", `/api/files/${added.data.id}/content`)).status, 200);
    assert.deepEqual((await a.ok("GET", `/api/files?q=${encodeURIComponent("مراسلة")}`)).total, 1);
    assert.equal(
      (await a.add({ name: "b.txt", commentaire: "x".repeat(4001) })).status,
      400,
      "trop long : dit, pas coupé en silence",
    );
  }),
);

test(
  "recherche : le meilleur résultat d'abord, et toujours à jour",
  withServer(async (a) => {
    const dir = (await a.ok("POST", "/api/folders", { name: "Contentieux" })).id;
    const sub = (await a.ok("POST", "/api/folders", { name: "2020", parentId: dir })).id;
    const kw = (await a.ok("POST", "/api/keywords", { name: "Garantie", themeIds: [] })).id;
    await a.add({ name: "0142.12.03.2020.DGAJ.MF.pdf", objet: "Mainlevée d'hypothèque", date: "2020-03-12", folderId: sub });
    await a.add({
      name: "0900.01.02.2025.DGAJ.MF.pdf",
      objet: "Bail commercial",
      date: "2025-02-01",
      commentaire: "Voir le 0142",
    });
    const third = (await a.add({ name: "Lettre.pdf", objet: "Hypothèque sur un terrain", date: "2024-05-01" })).data;
    const find = (q: string, more = "") => names(a, `q=${encodeURIComponent(q)}${more}`);
    assert.deepEqual(await find("0142"), ["0142", "0900"], "le numéro exact avant une simple mention");
    assert.deepEqual(await find("142"), ["0142", "0900"], "sans le zéro");
    assert.deepEqual(await find("0142", "&sort=recent"), ["0900", "0142"], "sauf si la personne choisit l'ordre");
    assert.deepEqual(await find("les hypothèques"), ["Lett", "0142"], "pluriel et petits mots");
    assert.deepEqual(await find("mars 2020"), ["0142"], "date en toutes lettres");
    assert.deepEqual(await find("contentieux"), ["0142"], "dossier parent");

    await a.ok("PUT", `/api/files/${third.id}`, {
      name: third.name,
      objet: "Servitude de passage",
      keywordIds: [kw],
      themeIds: [],
    });
    assert.deepEqual(await find("servitude"), ["Lett"]);
    assert.deepEqual(await find("terrain"), []);
    assert.deepEqual(await find("garantie"), ["Lett"]);
    await a.ok("PUT", `/api/keywords/${kw}`, { name: "Caution", themeIds: [] });
    assert.deepEqual([await find("garantie"), await find("caution")], [[], ["Lett"]]);
    await a.ok("DELETE", `/api/keywords/${kw}`);
    assert.deepEqual(await find("caution"), []);
    await a.ok("PUT", `/api/folders/${dir}`, { name: "Litiges" });
    assert.deepEqual([await find("contentieux"), await find("litiges")], [[], ["0142"]]);

    const typo = await a.ok("GET", "/api/files?q=mainlevee%20hipoteque");
    assert.deepEqual([typo.total, typo.suggestion], [0, "mainlevée hypothèque"]);
    assert.equal((await a.ok("GET", "/api/files?q=zzzzzz")).suggestion, null);
    const hidden = await a.ok("GET", "/api/files?q=servitude&from=2001-01-01&to=2001-12-31");
    assert.deepEqual([hidden.total, hidden.elsewhere], [0, 1], "la recherche marche, c'est l'année qui bloque");

    for (let i = 0; i < 45; i++) await a.add({ name: `Série ${String(i).padStart(2, "0")}.txt` });
    const seen = new Set<string>();
    for (const offset of [0, 20, 40])
      for (const f of (await a.ok("GET", `/api/files?q=serie&limit=20&offset=${offset}`)).items) seen.add(f.id);
    assert.equal(seen.size, 45, "page après page, sans oubli ni doublon");
  }),
);

test(
  "recherche préparée petit à petit, même si des documents arrivent pendant ce temps",
  withServer(async (a) => {
    tx(a.db, () => {
      for (let i = 0; i < 600; i++)
        run(
          a.db,
          "INSERT INTO files VALUES (?, ?, ?, NULL, NULL, NULL, NULL, 0, NULL, ?, ?)",
          `id${i}`,
          `Lot ${i}.pdf`,
          `Objet ${i}`,
          now(),
          now(),
        );
    });
    const ready = a.app.search.warmUp();
    await a.add({ name: "Arrivé pendant.pdf" });
    run(a.db, "UPDATE files SET objet = 'Changé' WHERE id = 'id3'");
    assert.equal((await a.ok("GET", "/api/files?q=change")).total, 1);
    await ready;
    assert.equal((await a.ok("GET", "/api/files?q=arrive")).total, 1);
    assert.equal((await a.ok("GET", "/api/files?q=lot")).total, 600);
    run(a.db, "DELETE FROM files WHERE id LIKE 'id%'");
    assert.equal((await a.ok("GET", "/api/files?q=lot")).total, 0);
  }),
);

test(
  "plusieurs fichiers à la fois : déplacer, étiqueter, télécharger",
  withServer(async (a) => {
    const x = await a.ok("POST", "/api/folders", { name: "X" });
    const g = await a.ok("POST", "/api/themes", { name: "G" });
    const k = await a.ok("POST", "/api/keywords", { name: "Fiscalité", themeIds: [g.id] });
    const [one, two] = [(await a.add({ name: "un.txt" })).data, (await a.add({ name: "deux.txt" })).data];
    await a.add({ name: "deux.txt", folderId: x.id });
    const m = await a.ok("POST", "/api/files/move", { items: [one, two].map((f) => ({ id: f.id, folderId: x.id })) });
    assert.deepEqual(
      [m.before, m.refused],
      [[{ id: one.id, folderId: null }], ["deux.txt"]],
      "un nom déjà pris n'est pas écrasé",
    );
    await a.ok("POST", "/api/files/move", { items: m.before });
    assert.equal((await a.ok("GET", "/api/files?q=un.txt")).items[0].folderId, null, "remis à sa place");
    assert.equal((await a.call("POST", "/api/files/move", { items: [{ id: one.id, folderId: "inconnu" }] })).status, 404);
    assert.equal((await a.call("POST", "/api/files/move", { items: [null, 3] })).status, 400);
    assert.equal((await a.ok("POST", "/api/files/tag", { ids: [one.id, two.id], keywordIds: [k.id] })).n, 2);
    const found = (await a.ok("GET", "/api/files?q=fiscalite")).items;
    assert.deepEqual([found.length, found[0].keywords.length, found[0].themes[0].name], [2, 1, "G"]);
    assert.equal((await a.call("POST", "/api/files/tag", { ids: [] })).status, 400);

    const { url } = await a.ok("POST", "/api/files/archive", { ids: [one.id, two.id] });
    const zip = await a.call("GET", url);
    assert.equal(zip.headers["content-type"], "application/zip");
    assert.ok(zip.data.includes("un.txt") && zip.data.includes("contenu deux.txt"));
    assert.equal((await a.call("GET", url)).status, 404, "une seule fois");
  }),
);

test(
  "corbeille : un document revient tel qu'il était, et part vraiment après 30 jours",
  withServer(async (a) => {
    const dir = (await a.ok("POST", "/api/folders", { name: "Avis" })).id;
    const kw = (await a.ok("POST", "/api/keywords", { name: "Hypothèque", themeIds: [] })).id;
    const meta = { name: "a.pdf", objet: "Objet", folderId: dir, date: "2025-01-02", commentaire: "c", keywordIds: [kw] };
    const doc = (await a.add(meta, "contenu")).data;
    await a.ok("POST", `/api/files/${doc.id}/seen`);
    assert.equal((await a.ok("GET", "/api/files/seen"))[0].id, doc.id);
    await a.ok("DELETE", `/api/files/${doc.id}`);
    assert.equal((await a.ok("GET", "/api/files?q=objet")).total, 0);
    assert.deepEqual(await a.ok("GET", "/api/files/seen"), []);
    const [t] = await a.ok("GET", "/api/trash");
    assert.deepEqual([t.name, t.folderPath, t.deletedBy, t.daysLeft], ["a.pdf", ["Avis"], "Amina Benali", 30]);
    const back = await a.ok("POST", `/api/trash/${doc.id}/restore`);
    assert.deepEqual(
      [back.objet, back.folderPath, back.date, back.commentaire, back.keywords[0].name],
      ["Objet", ["Avis"], "2025-01-02", "c", "Hypothèque"],
    );
    assert.equal((await a.call("GET", `/api/files/${doc.id}/content`)).data.toString(), "contenu");

    // Meanwhile its folder is gone, its keyword too, and its name is taken.
    await a.ok("DELETE", `/api/files/${doc.id}`);
    await a.ok("DELETE", `/api/folders/${dir}`);
    await a.ok("DELETE", `/api/keywords/${kw}`);
    await a.add({ name: "a.pdf" }, "autre");
    const again = await a.ok("POST", `/api/trash/${doc.id}/restore`);
    assert.deepEqual([again.name, again.folderPath, again.keywords], ["a (2).pdf", [], []]);
    assert.equal((await a.call("POST", `/api/trash/${doc.id}/restore`)).status, 404);

    await a.ok("DELETE", `/api/files/${doc.id}`);
    await a.maintenance.tick();
    assert.equal((await a.ok("GET", "/api/trash")).length, 1);
    run(a.db, "UPDATE trash SET deleted_at = ?", daysAgo(31));
    await a.maintenance.tick();
    assert.equal((await a.ok("GET", "/api/trash")).length, 0);
    assert.equal(stored(a), 1);
  }),
);
