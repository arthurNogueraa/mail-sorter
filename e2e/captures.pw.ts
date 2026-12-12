// Captures d'écran pour la revue visuelle (pas un test) : CAPTURES=<dossier> bunx playwright test e2e/captures.pw.ts
import { test } from "./binary-fixture";
import { signUp } from "./support/admin";

const dir = process.env.CAPTURES;
test.skip(!dir, "CAPTURES non défini");

test("captures", async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(app.baseURL);
  await page.screenshot({ path: `${dir}/00-setup.png` });
  await signUp(page, app);
  for (const [name, hash] of [
    ["01-activite", "#/"],
    ["02-boites", "#/boites"],
    ["03-regles", "#/profils"],
    ["04-reglages", "#/reglages"],
    ["05-banc", "#/banc"],
  ]) {
    await page.goto(`${app.baseURL}/${hash}`);
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
  // États d'attente : serveur ralenti volontairement.
  const slow = (ms: number) => async (route: import("@playwright/test").Route) => {
    await new Promise((r) => setTimeout(r, ms));
    await route.continue();
  };
  await page.route("**/api/profiles", slow(4000));
  await page.goto(`${app.baseURL}/#/profils`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/07-squelette.png` });
  await page.route("**/api/settings/general", slow(4000));
  await page.goto(`${app.baseURL}/#/reglages`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dir}/08-chargement.png` });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await page.goto(`${app.baseURL}/#/boites`);
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "light";
  });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}/06-boites-clair.png` });
});
