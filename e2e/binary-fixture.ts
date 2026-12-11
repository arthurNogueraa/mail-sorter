// Fixture Playwright : compile le binaire une fois, puis lance une instance neuve par test.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base } from "@playwright/test";

const root = join(__dirname, "..");
// Un binaire par worker : sinon un worker peut lancer le fichier qu'un autre est en train d'écrire (ETXTBSY).
const binary = join(
  root,
  `apps/server/dist/mail-sorter-e2e-${process.env.TEST_PARALLEL_INDEX ?? process.pid}`,
);
let compiled = false;

function compileOnce() {
  if (compiled) return;
  // Dossier courant temporaire : Bun 1.4 y laisse un fichier .bun-build par compilation.
  const cwd = mkdtempSync(join(tmpdir(), "mail-sorter-pw-build-"));
  const r = spawnSync(
    "bun",
    ["build", "--compile", join(root, "apps/server/src/main.ts"), "--outfile", binary],
    {
      cwd,
      encoding: "utf8",
    },
  );
  rmSync(cwd, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`compilation échouée : ${r.stderr}`);
  compiled = true;
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const srv = createServer().listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
  });
}

export type RunningApp = { baseURL: string; setupCode: () => string };

/** Lance une instance neuve du binaire sur un répertoire de données vierge. */
export async function launchApp(): Promise<{ app: RunningApp; stop: () => void }> {
  compileOnce();
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-pw-"));
  const port = await freePort();
  const proc = spawn(binary, ["--data-dir", dataDir, "--port", String(port)]);
  let logs = "";
  proc.stdout.on("data", (d) => {
    logs += d.toString();
  });
  for (let i = 0; i < 100 && !logs.includes("à l'écoute"); i++) await new Promise((r) => setTimeout(r, 50));
  return {
    app: {
      baseURL: `http://127.0.0.1:${port}`,
      setupCode: () => logs.match(/[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/)?.[0] ?? "",
    },
    stop: () => {
      proc.kill("SIGTERM");
      // Le serveur peut encore écrire pendant son arrêt : quelques nouvelles tentatives évitent ENOTEMPTY.
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    },
  };
}

export const test = base.extend<{ app: RunningApp }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright exige ce motif pour une fixture sans dépendance.
  app: async ({}, use) => {
    const { app, stop } = await launchApp();
    await use(app);
    stop();
  },
});
export { expect } from "@playwright/test";
