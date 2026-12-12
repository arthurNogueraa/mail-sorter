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
