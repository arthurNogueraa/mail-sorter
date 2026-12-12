// Captures de revue UX sur l'aperçu (copie des données réelles). Usage : bun capture.mjs <token> <dossier> [clair]
import { chromium } from "@playwright/test";
const [token, dir, theme] = process.argv.slice(2);
const PORT = process.env.PORT ?? "4830";
const b = await chromium.launch();
import { existsSync } from "node:fs";
const state = `${import.meta.dir}/session-${PORT}.json`;
const ctx = await b.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  ...(existsSync(state) ? { storageState: state } : {}),
});
const p = await ctx.newPage();
if (!existsSync(state)) {
  await p.goto(`http://127.0.0.1:${PORT}/__desktop/session?token=${token}`);
  await ctx.storageState({ path: state });
}
const only = process.env.ONLY?.split(",");
if (theme) {
  await p.goto(`http://127.0.0.1:${PORT}/`);
  await p.evaluate(() => localStorage.setItem("mail-sorter.theme", "light"));
  await p.reload();
}
const shots = [
  ["01-activite", "#/"],
  ["02-surveillance", "#/surveillance"],
  ["03-regles", "#/profils"],
  ["04-amelioration", "#/amelioration"],
  ["05-banc", "#/banc"],
  ["06-boites", "#/boites"],
  ["07-reglages", "#/reglages"],
  ["08-alertes", "#/reglages/alertes"],
  ["09-fournisseurs", "#/fournisseurs"],
  ["10-securite", "#/securite"],
  ["11-ia", "#/reglages/ia"],
  ["12-sauvegarde", "#/reglages/sauvegarde"],
  ["13-demarrage", "#/demarrage"],
];
for (const [name, hash] of shots.filter(([n]) => !only || only.some((o) => n.startsWith(o)))) {
  await p.goto(`http://127.0.0.1:${PORT}/${hash}`);
  await p.reload();
  await p.waitForTimeout(900);
  await p.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}
if (only && !only.includes("14")) { await b.close(); process.exit(0); }
// Formulaires ouverts
await p.goto(`http://127.0.0.1:${PORT}/#/boites`);
await p.waitForTimeout(700);
const add = p.getByRole("button", { name: /Ajouter une Boîte/ }).first();
if (await add.count()) { await add.click(); await p.waitForTimeout(500); await p.screenshot({ path: `${dir}/14-boite-ajout.png`, fullPage: true }); }
await p.goto(`http://127.0.0.1:${PORT}/#/profils`);
await p.waitForTimeout(700);
const first = p.locator(".list-rows a, .list-rows button, .profile-list a").first();
if (await first.count()) { await first.click(); await p.waitForTimeout(700); await p.screenshot({ path: `${dir}/15-profil.png`, fullPage: true }); }
await p.keyboard.press("Meta+k"); await p.waitForTimeout(400); await p.screenshot({ path: `${dir}/16-palette.png` });
await b.close();
