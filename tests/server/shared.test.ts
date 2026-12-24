import assert from "node:assert/strict";
import { test } from "node:test";
import { distance, parseQuery } from "../../server/search/query.ts";
import { LoginGuard } from "../../server/security/login-guard.ts";
import { isKnownHash, temporaryPassword } from "../../server/security/passwords.ts";
import { isProgram, safeName, uniquePaths } from "../../server/storage/documents.ts";
import { parseCote, splitExt } from "../../shared/cote.ts";
import { passwordProblem } from "../../shared/password-policy.ts";
import { withNeeded, withoutPermission } from "../../shared/permissions.ts";

test("codification", () => {
  assert.deepEqual(parseCote("0142.12.03.2025.DGAJ.MF.pdf"), { num: "0142", d: "12", m: "03", y: "2025", dg: "DGAJ", min: "MF" });
  assert.equal(parseCote("0142.12.03.2025.DGAJ.MHUV")?.min, "MHUV");
  assert.equal(parseCote("0142.31.02.2025.DGAJ.MF.pdf"), null, "31 février");
  assert.equal(parseCote("Rapport annuel.pdf"), null);
  assert.deepEqual(splitExt("0142.12.03.2025.DGAJ.MHUV"), ["0142.12.03.2025.DGAJ.MHUV", ""]);
  assert.deepEqual(splitExt("0142.12.03.2025.DGAJ.MF.pdf"), ["0142.12.03.2025.DGAJ.MF", ".pdf"]);
});

test("un droit entraîne ceux dont il dépend", () => {
  assert.ok(withNeeded(["FILES_UPLOAD"]).includes("FILTERS_VIEW"));
  assert.deepEqual(withoutPermission(["FILES_VIEW", "FILTERS_VIEW", "FILES_DELETE"], "FILTERS_VIEW"), []);
});

test("les questions sont comprises comme les gens les écrivent", () => {
  assert.deepEqual(parseQuery("Les mainlevées d'hypothèques"), ["mainlevee", "hypotheque"]);
  assert.deepEqual(parseQuery("N°142 du 12/3/2025"), ["142", "12.03.2025"]);
  assert.deepEqual(parseQuery("de la"), ["de", "la"], "rien d'autre à chercher");
  assert.deepEqual(parseQuery(null), []);
  assert.ok(parseQuery("mot ".repeat(1).concat("abcd efgh ijkl ".repeat(500))).length <= 12, "une question énorme est coupée");
  assert.equal(distance("hipoteque", "hypotheque", 3), 2);
  assert.ok(distance("bail", "hypotheque", 2) > 2);
});

test("mots de passe : règles", () => {
  for (const bad of [
    "court",
    "Admin-2026!",
    "motdepasse123",
    "1234567890",
    "aaaaaaaaaaaa",
    "abcdefghijkl",
    "8274619305",
    "azertyuiop",
  ])
    assert.ok(passwordProblem(bad), bad);
  assert.ok(passwordProblem("Benali-soleil-2", ["Benali"]), "contient le nom");
  assert.ok(passwordProblem("x".repeat(129)));
  for (const good of ["Trois-mots-rares", "الجزائر-قسنطينة-42", temporaryPassword()])
    assert.equal(passwordProblem(good, ["a.benali"]), null, good);
  assert.ok(isKnownHash(`$2b$10$${"a".repeat(53)}`));
  assert.ok(!isKnownHash(`$2b$31$${"a".repeat(53)}`), "un calcul sans fin est refusé");
  assert.ok(!isKnownHash("scrypt$1073741824$8$3$aaaa$bbbb"));
});

test("essais de connexion : l'attente double à chaque erreur", (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const guard = new LoginGuard(3);
  guard.count("Karim");
  guard.count("karim");
  assert.equal(guard.wait("KARIM"), 0);
  guard.count("karim");
  assert.equal(guard.wait("karim"), 30);
  t.mock.timers.tick(30_000);
  assert.equal(guard.wait("karim"), 0);
  guard.count("karim");
  assert.equal(guard.wait("karim"), 60);
  for (let i = 0; i < 20; i++) guard.count("karim");
  assert.equal(guard.wait("karim"), 900, "15 minutes au plus");
  guard.takeBack("karim");
  assert.equal(guard.wait("karim"), 0, "l'essai était juste : pas d'attente");
  guard.count("karim");
  assert.equal(guard.wait("karim"), 900, "mais les erreurs d'avant comptent encore");
  t.mock.timers.tick(61 * 60_000);
  guard.count("karim");
  assert.equal(guard.wait("karim"), 0, "oubliées après une heure sans erreur");
});

test("noms de fichiers qui sortent de l'application", () => {
  assert.equal(safeName('a/b\\c:d*?"<>|.pdf'), "a-b-c-d------.pdf");
  assert.equal(safeName("../../etc/passwd"), "-..-etc-passwd");
  assert.equal(safeName("CON.txt"), "_CON.txt");
  assert.equal(safeName("..."), "document");
  assert.equal(safeName(`${"x".repeat(300)}.pdf`).length, 150);
  const place = uniquePaths();
  assert.deepEqual(
    [place("", "Note.pdf"), place("", "note.PDF"), place("a/", "note.pdf")],
    ["Note.pdf", "note (2).PDF", "a/note.pdf"],
  );
  for (const bad of ["virus.exe", "a.pdf.JS", "x.Lnk ", "macro.vbs"]) assert.ok(isProgram(bad), bad);
  for (const good of ["note.pdf", "tableau.xlsx", "0142.12.03.2025.DGAJ.MF"]) assert.ok(!isProgram(good), good);
});
