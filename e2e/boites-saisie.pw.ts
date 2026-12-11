import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";

test("ajout d'une Boîte : le serveur est déduit de l'adresse, Enregistrer attend un test réussi", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  await page.getByRole("link", { name: "Boîtes", exact: true }).click();
  await page.getByRole("button", { name: "Ajouter ma première Boîte" }).click();
  const form = page.getByRole("form", { name: "Nouvelle Boîte" });
  await form.getByLabel("Identifiant").fill("marie.dupont@gmail.com");
  await expect(form).toContainText("Gmail reconnu");
  await expect(form).toContainText("mot de passe d'application");
  await form.getByText("Réglages du serveur").click();
  await expect(form.getByLabel("Serveur IMAP")).toHaveValue("imap.gmail.com");
  await expect(form.getByLabel("Port", { exact: true })).toHaveValue("993");
  await expect(form.getByRole("button", { name: "Enregistrer" })).toBeDisabled();

  // Un serveur saisi à la main n'est plus remplacé.
  await form.getByLabel("Serveur IMAP").fill("mail.exemple.org");
  await form.getByLabel("Identifiant").fill("marie@orange.fr");
  await expect(form.getByLabel("Serveur IMAP")).toHaveValue("mail.exemple.org");
});
