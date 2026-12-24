// Fills a new data folder with fictional documents, to try the application: npm run demo -- [folder]
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { start } from "../tests/server/helpers.ts";

const PASSWORD = "Essai-CNL-2026";
const dir = resolve(process.argv[2] ?? "data");
if (existsSync(dir)) {
  console.error(`Le dossier ${dir} existe déjà : choisissez-en un autre, ou supprimez-le.`);
  process.exit(1);
}

/** A one-page PDF, written by hand: no library needed. */
function pdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/[\\()]/g, "\\$&");
  const text = lines
    .map((l, i) => `BT /F${i === 0 || i === 2 ? 2 : 1} ${i === 2 ? 15 : 11} Tf 64 ${770 - i * 26} Td (${esc(l)}) Tj ET`)
    .join("\n");
  const objs = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>>>",
    `<</Length ${Buffer.byteLength(text, "latin1")}>>\nstream\n${text}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>",
  ];
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => {
    const p = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return p;
  });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

const a = await start(dir);
await a.ok("POST", "/api/setup", {
  firstName: "Amina",
  lastName: "Benali",
  email: "demo",
  password: PASSWORD,
  org: "Direction de démonstration",
  code: a.setupCode,
});
const tree = async (kind: string, name: string, parentId?: string) =>
  (await a.ok("POST", `/api/${kind}`, { name, parentId })).id as string;
const F: Record<string, string> = {};
F.avis = await tree("folders", "Avis juridiques");
F.a25 = await tree("folders", "2025", F.avis);
F.a24 = await tree("folders", "2024", F.avis);
F.notes = await tree("folders", "Notes et circulaires");
F.conv = await tree("folders", "Conventions");
F.pv = await tree("folders", "Procès-verbaux");
F.marches = await tree("folders", "Marchés publics");
F.rh = await tree("folders", "Ressources humaines");
const T: Record<string, string> = {};
T.jur = await tree("themes", "Juridique");
T.cont = await tree("themes", "Contentieux", T.jur);
T.fin = await tree("themes", "Financement");
T.fonc = await tree("themes", "Foncier");
T.rh = await tree("themes", "Personnel");
const K: Record<string, string> = {};
const themeOf: Record<string, string[]> = {};
for (const [name, ...themes] of [
  ["Hypothèque", "fonc", "fin"],
  ["Mainlevée", "fin"],
  ["Taux bonifié", "fin"],
  ["Garantie", "fin"],
  ["Recouvrement", "cont"],
  ["Saisie immobilière", "cont"],
  ["Acte notarié", "fonc"],
  ["Livret foncier", "fonc"],
  ["Logement promotionnel aidé", "fin"],
  ["Marchés publics", "jur"],
  ["Fiscalité", "jur"],
  ["Délégation de pouvoirs", "jur"],
  ["Statut du personnel", "rh"],
  ["Formation", "rh"],
]) {
  themeOf[name] = themes.map((t) => T[t]);
  K[name] = (await a.ok("POST", "/api/keywords", { name, themeIds: themeOf[name] })).id;
}
const docs: [string, string, string, string[], string?][] = [
  ["0171.19.09.2025.DGF.MF", "Traitement fiscal des conventions de financement", "a25", ["Fiscalité"]],
  [
    "0163.05.06.2025.DGAJ.MJ",
    "Procédure de saisie sur un bien hypothéqué",
    "a25",
    ["Saisie immobilière", "Recouvrement", "Hypothèque"],
    "Délais de procédure à respecter devant le tribunal compétent.",
  ],
  [
    "0157.27.04.2025.DGCR.MHUV",
    "Conditions du taux bonifié pour le logement promotionnel aidé",
    "a25",
    ["Logement promotionnel aidé", "Taux bonifié"],
  ],
  [
    "0142.12.03.2025.DGAJ.MF",
    "Mainlevée d'hypothèque après remboursement anticipé",
    "a25",
    ["Hypothèque", "Mainlevée", "Acte notarié"],
    "Avis favorable sous réserve de l'attestation de solde.",
  ],
  [
    "0110.22.10.2024.DGRH.MF",
    "Délégation de signature des responsables de structures",
    "a24",
    ["Délégation de pouvoirs", "Statut du personnel"],
  ],
  ["0095.03.05.2024.DGCR.MF", "Recouvrement des créances garanties par caution", "a24", ["Recouvrement", "Garantie"]],
  [
    "0088.14.02.2024.DGAJ.MHUV",
    "Valeur du livret foncier comme garantie",
    "a24",
    ["Livret foncier", "Garantie"],
    "À rapprocher de l'avis 0142.",
  ],
  ["0031.16.07.2025.DGCR.MHUV", "Convention de financement d'un programme de logements", "conv", ["Logement promotionnel aidé"]],
  ["0027.11.03.2025.DGF.MF", "Convention cadre avec les notaires", "conv", ["Acte notarié"]],
  ["0018.08.01.2025.DGAJ.MF", "Seuils applicables aux marchés publics", "notes", ["Marchés publics"]],
  ["0021.02.02.2025.DGRH.MF", "Calendrier de formation des cadres", "notes", ["Formation"]],
  ["0007.30.11.2025.DGAJ.MF", "Procès-verbal du comité juridique", "pv", ["Délégation de pouvoirs"]],
  ["0004.15.05.2025.DGAJ.MF", "Procès-verbal de la commission des marchés", "pv", ["Marchés publics"]],
  ["0052.20.08.2025.DGF.MF", "Cahier des charges du matériel informatique", "marches", ["Marchés publics"]],
];
for (const [code, objet, folder, kws, commentaire] of docs) {
  const [num, d, m, y, dg, min] = code.split(".");
  const r = await a.add(
    {
      name: `${code}.pdf`,
      objet,
      folderId: F[folder],
      date: `${y}-${m}-${d}`,
      keywordIds: kws.map((k) => K[k]),
      themeIds: [...new Set(kws.flatMap((k) => themeOf[k]))],
      commentaire,
    },
    pdf([
      `${dg} - ${min}`,
      "",
      `N° ${num} du ${d}/${m}/${y}`,
      `Objet : ${objet}`,
      "",
      "DOCUMENT FICTIF, créé seulement pour la démonstration.",
      "",
      "Ce texte remplace le contenu d'un vrai document.",
    ]),
  );
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
}
await a.add({ name: "Note de service non classée.txt" }, "Document fictif de démonstration, sans dossier ni mot-clé.");
const role = async (name: string, description: string, permissions: string[]) =>
  (await a.ok("POST", "/api/roles", { name, description, permissions })).id as string;
const reader = await role("Responsable de structure", "Recherche et consulte les documents", ["FILES_VIEW", "FOLDERS_VIEW"]);
const keeper = await role("Gestionnaire", "Ajoute et range les documents", [
  "DASHBOARD_VIEW",
  "FILES_VIEW",
  "FILES_UPLOAD",
  "FILES_UPDATE",
  "FOLDERS_VIEW",
  "FOLDERS_CREATE",
  "FOLDERS_UPDATE",
  "FILTERS_CREATE",
  "FILTERS_UPDATE",
]);
await a.ok("POST", "/api/users", {
  email: "karim",
  firstName: "Karim",
  lastName: "Haddad",
  password: PASSWORD,
  roleIds: [reader],
});
await a.ok("POST", "/api/users", {
  email: "samira",
  firstName: "Samira",
  lastName: "Mansouri",
  password: PASSWORD,
  roleIds: [keeper],
});
a.db.exec("UPDATE users SET must_change_password = 0"); // only for a demonstration
await a.close();
console.log(`Données de démonstration : ${dir}
Pour essayer : CNL_DATA_DIR="${dir}" npm start
Identifiant « demo » (ou « karim », « samira »), mot de passe « ${PASSWORD} »`);
