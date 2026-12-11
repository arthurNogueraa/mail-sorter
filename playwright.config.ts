import { defineConfig } from "@playwright/test";

// Les parcours navigateur s'exécutent contre le binaire compilé (voir e2e/binary-fixture.ts).
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  timeout: 60_000,
  use: { headless: true, locale: "fr-FR" },
  reporter: [["list"]],
});
