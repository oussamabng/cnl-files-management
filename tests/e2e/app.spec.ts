import { readFileSync } from "node:fs";
import { ADMIN, PASSWORD } from "../server/helpers.ts";
import { expect, signIn, test } from "./fixtures.ts";

test("première ouverture : code, compte administrateur, accueil", async ({ page, fresh }) => {
  await page.goto(fresh.url);
  await page.getByLabel("Code d'installation").fill("AAAA-BBBB-CCCC");
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByText("Ce code d'installation n'est pas correct.")).toBeVisible();

  await page.goto(`${fresh.url}/#/installation?code=${fresh.setupCode}`);
  await page.reload();
  await page.getByRole("button", { name: /Je commence/ }).click();
  expect(page.url()).not.toContain("code=");
  await page.getByLabel("Prénom").fill(ADMIN.firstName);
  await page.getByLabel("Nom", { exact: true }).fill(ADMIN.lastName);
  await page.getByLabel("Identifiant").fill(ADMIN.email);
  await page.getByLabel("Mot de passe", { exact: true }).fill("1234");
  await page.getByLabel("Confirmer").fill("1234");
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.getByText("au moins 10 caractères")).toBeVisible();
  await page.getByLabel("Mot de passe", { exact: true }).fill(ADMIN.password);
  await page.getByLabel("Confirmer").fill(ADMIN.password);
  await page.getByRole("button", { name: "Commencer" }).click();
  await expect(page.getByText(`Bonjour ${ADMIN.firstName}`)).toBeVisible();
  await expect(page.getByText("Pour commencer")).toBeVisible();
});

test("ajouter, chercher, lire, supprimer et reprendre un fichier", async ({ page, server }) => {
  await page.goto(server.url);
  await page.getByRole("button", { name: "Ajouter des fichiers" }).click();
  await page.locator('[data-upload] input[type="file"]').setInputFiles({
    name: "0142.12.03.2025.DGAJ.MF.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Texte du document été"),
  });
  await page.getByLabel(/^Objet/).fill("Mainlevée d'hypothèque");
  await page.getByRole("button", { name: "Ajouter le fichier" }).click();
  await expect(page.getByText("Le fichier est ajouté.")).toBeVisible();

  await page.locator("#search").fill("hypotheque");
  await page.locator("#search").press("Enter");
  await page.getByRole("row", { name: /Mainlevée/ }).click();
  await expect(page.getByText("Texte du document été")).toBeVisible();
  await page.keyboard.press("Escape");

  await page
    .getByRole("row", { name: /Mainlevée/ })
    .getByRole("button")
    .last()
    .click();
  await page.getByRole("menuitem", { name: "Supprimer" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Supprimer" }).click();
  await expect(page.getByText("Le fichier est dans la corbeille.")).toBeVisible();
  await page.getByRole("link", { name: "Corbeille" }).click();
  await page.getByRole("button", { name: "Restaurer" }).click();
  await expect(page.getByText("La corbeille est vide")).toBeVisible();
});

test("un PDF s'affiche, avec la politique de sécurité du navigateur", async ({ page, server }) => {
  await server.add({ name: "exemple.pdf" }, readFileSync("tests/fixtures/exemple.pdf"));
  await page.goto(`${server.url}/#/fichiers`);
  await page.getByRole("row", { name: /exemple/ }).click();
  const canvas = page.getByRole("img", { name: "Page 1" });
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((c: HTMLCanvasElement) => new Set(c.getContext("2d")?.getImageData(0, 0, c.width, c.height).data).size),
    )
    .toBeGreaterThan(2);
});

test("télécharger plusieurs fichiers dans une archive", async ({ page, server }) => {
  await server.add({ name: "un.txt" });
  await server.add({ name: "deux.txt" });
  await page.goto(`${server.url}/#/fichiers`);
  await page.getByRole("checkbox", { name: "Sélectionner toute la page" }).click();
  const wait = page.waitForEvent("download");
  await page.getByRole("toolbar", { name: "Fichiers sélectionnés" }).getByRole("button", { name: "Télécharger" }).click();
  expect((await wait).suggestedFilename()).toMatch(/\.zip$/);
});

test("nouveau collègue : mot de passe provisoire, puis le sien, et seulement ses droits", async ({ page, server, browser }) => {
  await server.ok("POST", "/api/roles", { name: "Lecteur", permissions: ["FILES_VIEW"] });
  await page.goto(`${server.url}/#/utilisateurs`);
  await page.getByRole("button", { name: "Nouvel utilisateur" }).click();
  await page.getByLabel("Prénom").fill("Karim");
  await page.getByLabel("Nom", { exact: true }).fill("Haddad");
  await page.getByLabel("Identifiant").fill("karim");
  await page.getByRole("button", { name: "Générer un mot de passe" }).click();
  const given = await page.getByLabel("Mot de passe", { exact: true }).inputValue();
  expect(given).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await page.getByLabel("Rôles", { exact: true }).click();
  await page.getByRole("option", { name: /Lecteur/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByText("Karim peut maintenant se connecter.")).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, server, "karim", given);
  await expect(other.getByRole("heading", { name: "Choisissez votre mot de passe" })).toBeVisible();
  await other.getByLabel("Mot de passe actuel").fill(given);
  await other.getByLabel("Nouveau mot de passe", { exact: true }).fill(PASSWORD);
  await other.getByLabel("Confirmer le nouveau mot de passe").fill(PASSWORD);
  await other.getByRole("button", { name: "Enregistrer et continuer" }).click();
  await expect(other.getByRole("link", { name: "Fichiers" })).toBeVisible();
  await expect(other.getByRole("link", { name: "Utilisateurs" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "Ajouter des fichiers" })).toHaveCount(0);
  await other.context().close();
});

test("sauvegarder, télécharger, puis remplacer les données", async ({ page, server }) => {
  await server.add({ name: "avant.txt" });
  await page.goto(`${server.url}/#/sauvegarde`);
  await page.getByRole("button", { name: "Sauvegarder maintenant" }).click();
  await expect(page.getByText("La sauvegarde est terminée et vérifiée")).toBeVisible();
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name: "Télécharger la sauvegarde" }).click();
  const file = await (await wait).path();

  await server.add({ name: "apres.txt" });
  await page
    .getByLabel("Fichier de sauvegarde")
    .setInputFiles({ name: "sauvegarde.zip", mimeType: "application/zip", buffer: readFileSync(file) });
  await expect(page.getByText(/^1 fichier, 0 dossier/)).toBeVisible();
  await page.getByText("Remplacer toutes les données").click();
  await page.getByRole("button", { name: "Remplacer les données" }).click();
  await page.getByRole("button", { name: "Tout remplacer" }).click();
  await expect(page.getByText("L'import est terminé")).toBeVisible();
  expect((await server.ok("GET", "/api/files")).items.map((f: { name: string }) => f.name)).toEqual(["avant.txt"]);
  await expect(page.getByRole("cell", { name: "Avant un import" })).toBeVisible();
});

test("journal, paramètres et aide", async ({ page, server }) => {
  await server.add({ name: "a.txt" });
  await page.goto(`${server.url}/#/journal`);
  await expect(page.getByRole("cell", { name: "Ajout d'un fichier" })).toBeVisible();
  await page.getByLabel("Rechercher dans le journal").fill("zzz");
  await expect(page.getByText("Aucune action ne correspond")).toBeVisible();
  await page.goto(`${server.url}/#/parametres`);
  await page.getByLabel("Nom de votre structure").fill("Direction de test");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("link", { name: /Direction de test/ })).toBeVisible();
  await page.goto(`${server.url}/#/aide`);
  await expect(page.getByText("Retrouver un fichier")).toBeVisible();
});

test("changer son mot de passe et se déconnecter", async ({ page, server }) => {
  await page.goto(server.url);
  await page.getByRole("button", { name: "Mon compte" }).click();
  await page.getByRole("menuitem", { name: "Changer mon mot de passe" }).click();
  await page.getByLabel("Mot de passe actuel").fill(ADMIN.password);
  await page.getByLabel("Nouveau mot de passe", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirmer le nouveau mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByText("Votre mot de passe est changé.")).toBeVisible();
  await page.getByRole("button", { name: "Mon compte" }).click();
  await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
  await expect(page.getByRole("button", { name: "Se connecter" })).toBeVisible();
});
