import { expect, test } from "./binary-fixture";
import { signUp } from "./support/admin";
import { type FakeLlmE2E, startFakeLlm } from "./support/fake-llm";

let fake: FakeLlmE2E;
test.beforeEach(async () => {
  fake = await startFakeLlm({
    apiKey: "sk-or",
    reply: JSON.stringify({
      scores: { pro: 0.7, newsletters: 0.1, pro_factures: 0.93 },
      justification: "Facture EDF de décembre.",
    }),
    models: [
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
});
test.afterEach(() => fake.stop());

test("éditeur de Profils : arbre (glisser-déposer), aperçu, essai, Versions, association à une Boîte", async ({
  page,
  app,
}) => {
  await signUp(page, app);
  await page.request.post(`${app.baseURL}/api/providers`, {
    data: { name: "OpenRouter", kind: "openai-compatible", baseUrl: `${fake.url}/v1`, apiKey: "sk-or-test" },
  });
  const mailbox = await page.request.post(`${app.baseURL}/api/mailboxes`, {
    data: {
      name: "Perso",
      host: "imap.exemple.test",
      port: 993,
      security: "tls",
      username: "moi",
      password: "x",
    },
  });
  expect(mailbox.status(), await mailbox.text()).toBe(201);

  await page.getByRole("link", { name: "Règles de tri" }).click();
  await page.getByRole("button", { name: "Nouveau Profil" }).click();
  await page.getByLabel("Nom du Profil").fill("Tri perso");
  await page.getByLabel("Fournisseur", { exact: true }).selectOption({ label: "OpenRouter" });
  await page.getByLabel("Modèle", { exact: true }).selectOption("openai/gpt-4.1-mini");

  // Arbre : Pro, Newsletters, puis Factures sous Pro.
  const newCategory = page.getByLabel("Nouvelle Catégorie");
  await newCategory.fill("Pro");
  await page.getByRole("button", { name: "Ajouter la Catégorie" }).click();
  await newCategory.fill("Newsletters");
  await page.getByRole("button", { name: "Ajouter la Catégorie" }).click();
  await page.getByRole("button", { name: "Ajouter une sous-Catégorie à Pro" }).click();
  await page.getByLabel("Nom de la Catégorie pro_categorie").fill("Factures");
  await page.getByLabel("Description de Factures").fill("Factures et relevés.");

  const tree = page.getByRole("list", { name: "Catégories" });
  // L'ordre de l'arbre se lit sur les poignées « Déplacer <nom> ».
  const order = () =>
    tree
      .getByRole("button", { name: /^Déplacer / })
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await expect.poll(order).toEqual(["Déplacer Pro", "Déplacer Factures", "Déplacer Newsletters"]);

  // Glisser-déposer : Newsletters tout en haut (dnd-kit, à la souris).
  const handle = page.getByRole("button", { name: "Déplacer Newsletters" });
  const target = page.getByRole("button", { name: "Déplacer Pro" });
  // Mesurer APRÈS le défilement : sinon la souris vise des positions périmées.
  await page.setViewportSize({ width: 1280, height: 1400 });
  await target.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("poignées introuvables");
  // dnd-kit active le glisser après 4 px ; on lui laisse le temps de mesurer les cibles entre chaque étape.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 10, { steps: 5 });
  await page.waitForTimeout(150);
  await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 20 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect.poll(order).toEqual(["Déplacer Newsletters", "Déplacer Pro", "Déplacer Factures"]);

  await page.getByLabel("Pièces jointes").check();
  await page.getByLabel("Consignes").fill("Les emails EDF sont des factures.");

  // Aperçu (sans appel au modèle) puis essai sur un email d'exemple.
  await page.getByLabel("Sujet de l'email d'exemple").fill("Votre facture de décembre");
  await page.getByLabel("Expéditeur de l'email d'exemple").fill("factures@clients.edf.fr");
  await page.getByLabel("Texte de l'email d'exemple").fill("Votre facture de 84,20 € est disponible.");
  await page.getByRole("button", { name: "Voir le prompt" }).click();
  await expect(page.getByLabel("Prompt système")).toContainText(
    "pro_factures : Pro > Factures. Factures et relevés.",
  );
  await expect(page.getByLabel("Prompt système")).toContainText("Les emails EDF sont des factures.");
  await page.getByRole("button", { name: "Essayer sur cet email" }).click();
  const trial = page.getByRole("region", { name: "Résultat de l'essai" });
  await expect(trial).toContainText("Pro > Factures");
  await expect(trial).toContainText("Pro/Factures/edf.fr");
  await expect(trial).toContainText("Facture EDF de décembre.");

  await page.getByRole("button", { name: "Enregistrer le Profil" }).click();
  await expect(page.getByRole("status", { name: "Version courante" })).toHaveText("Version 1");

  await page.getByLabel("Consignes").fill("Sois strict.");
  await page.getByRole("button", { name: "Enregistrer le Profil" }).click();
  await expect(page.getByRole("status", { name: "Version courante" })).toHaveText("Version 2");

  await page.getByRole("button", { name: "Historique des Versions" }).click();
  await page.getByRole("button", { name: "Comparer la Version 1 à la Version courante" }).click();
  await expect(page.getByRole("region", { name: "Comparaison" })).toContainText("Consignes modifiées");
  await page.getByRole("button", { name: "Restaurer la Version 1" }).click();
  await expect(page.getByRole("status", { name: "Version courante" })).toHaveText("Version 3");
  await expect(page.getByLabel("Consignes")).toHaveValue("Les emails EDF sont des factures.");

  // Association à une Boîte.
  await page.getByRole("link", { name: "Boîtes" }).click();
  const card = page.getByRole("region", { name: "Perso" });
  await card.getByLabel("Profil actif").selectOption({ label: "Tri perso" });
  await page.reload();
  await expect(page.getByRole("region", { name: "Perso" }).getByLabel("Profil actif")).toHaveValue(/\d+/);
  await expect(page.getByRole("region", { name: "Perso" })).toContainText("Tri perso");
});
