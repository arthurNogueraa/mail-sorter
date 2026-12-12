// Capture du menu mobile ouvert (390 × 844) sur la version de travail.
import { chromium } from "@playwright/test";
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: `${import.meta.dir}/session-4831.json` });
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:4831/#/");
await p.waitForTimeout(800);
await p.getByRole("button", { name: "Menu" }).click();
await p.waitForTimeout(500);
await p.screenshot({ path: `${import.meta.dir}/apres/17-menu-mobile.png` });
await b.close();
