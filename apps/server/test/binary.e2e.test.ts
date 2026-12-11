// Test d'intégration : compile le vrai binaire et le pilote comme un utilisateur.
import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_INPUT_SETTINGS } from "@mail-sorter/core";
import { openDatabase } from "../src/db/database";
import { migrations } from "../src/db/migrations";
import { MailboxService } from "../src/mailboxes/mailbox-service";
import { ProfileService } from "../src/profiles/profile-service";
import { ProviderService } from "../src/providers/provider-service";
import { FileKeyStore } from "../src/secrets/file-key-store";
import { openSecretVault } from "../src/secrets/secret-vault";
import { startFakeLlm } from "./support/fake-llm-server";

const serverDir = join(import.meta.dir, "..");
const workDir = mkdtempSync(join(tmpdir(), "mail-sorter-e2e-"));
const binary = join(workDir, process.platform === "win32" ? "mail-sorter.exe" : "mail-sorter");

beforeAll(() => {
  // Dossier courant temporaire : Bun 1.4 y laisse un fichier .bun-build par compilation (supprimé avec workDir).
  const build = Bun.spawnSync(
    ["bun", "build", "--compile", join(serverDir, "src/main.ts"), "--outfile", binary],
    {
      cwd: workDir,
    },
  );
  if (build.exitCode !== 0) throw new Error(`compilation échouée :\n${build.stderr.toString()}`);
}, 60_000);

afterAll(() => rmSync(workDir, { recursive: true, force: true }));

function freePort(): number {
  const probe = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  const { port } = probe;
  probe.stop(true);
  return port;
}

async function waitForHealth(url: string): Promise<Response> {
  for (let i = 0; i < 100; i++) {
    try {
      return await fetch(url);
    } catch {
      await Bun.sleep(50);
    }
  }
  throw new Error(`le binaire ne répond pas sur ${url}`);
}

test("démarre, répond sur /api/health, crée le répertoire de données et s'arrête proprement sur SIGTERM", async () => {
  const dataDir = join(workDir, "donnees");
  const port = freePort();
  const proc = Bun.spawn([binary, "--data-dir", dataDir, "--port", String(port)], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const res = await waitForHealth(`http://127.0.0.1:${port}/api/health`);
  const body = (await res.json()) as { status: string; dataDir: string; platform: string };
  expect(body.status).toBe("ok");
  expect(body.dataDir).toBe(dataDir);
  expect(body.platform).toBe(process.platform);
  expect(existsSync(dataDir)).toBe(true);
  proc.kill("SIGTERM");
  expect(await proc.exited).toBe(0);
}, 20_000);

test("refuse de démarrer sans --data-dir, avec un message et un code d'erreur", () => {
  const run = Bun.spawnSync([binary]);
  expect(run.exitCode).not.toBe(0);
  expect(run.stderr.toString()).toContain("--data-dir");
});

test("--help documente les arguments et sort avec le code 0", () => {
  const run = Bun.spawnSync([binary, "--help"]);
  expect(run.exitCode).toBe(0);
  expect(run.stdout.toString()).toContain("--data-dir");
});

test("crée et migre la base SQLite au démarrage", async () => {
  const dataDir = join(workDir, "base-neuve");
  const port = freePort();
  const proc = Bun.spawn([binary, "--data-dir", dataDir, "--port", String(port)], {
    stdout: "pipe",
    stderr: "pipe",
  });
  launched.add(proc);
  await waitForHealth(`http://127.0.0.1:${port}/api/health`);
  proc.kill("SIGTERM");
  expect(await proc.exited).toBe(0);
  const db = new Database(join(dataDir, "mail-sorter.sqlite"), { readonly: true });
  const applied = db.query<{ id: string }, []>("SELECT id FROM _migrations").all();
  db.close();
  expect(applied.length).toBeGreaterThan(0);
}, 20_000);

test("refuse de démarrer sur une base au schéma plus récent, avec un message clair", () => {
  const dataDir = join(workDir, "base-future");
  const init = Bun.spawnSync([binary, "--data-dir", dataDir, "--port", String(freePort()), "--check-only"]);
  expect(init.exitCode).toBe(0);
  const db = new Database(join(dataDir, "mail-sorter.sqlite"));
  db.run("INSERT INTO _migrations (id, applied_at) VALUES ('9999_futur', 'x')");
  db.run("UPDATE _app_meta SET value = '99.0.0' WHERE key = 'app_version'");
  db.close();

  const run = Bun.spawnSync([binary, "--data-dir", dataDir, "--port", String(freePort())]);
  expect(run.exitCode).not.toBe(0);
  const err = run.stderr.toString();
  expect(err).toContain("99.0.0");
  expect(err).toContain("restore-before-upgrade");
});

test("restore-before-upgrade sans copie disponible échoue proprement", () => {
  const dataDir = join(workDir, "sans-copie");
  expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
  const run = Bun.spawnSync([binary, "restore-before-upgrade", "--data-dir", dataDir]);
  expect(run.exitCode).not.toBe(0);
  expect(run.stderr.toString()).toMatch(/aucune copie/i);
});

test("au premier lancement, crée la clé maîtresse dans un fichier à part, lisible par le seul propriétaire", () => {
  const dataDir = join(workDir, "cle-neuve");
  expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
  const keyPath = join(dataDir, "master.key");
  expect(existsSync(keyPath)).toBe(true);
  if (process.platform !== "win32") expect(statSync(keyPath).mode & 0o777).toBe(0o600);
});

test("clé perdue : démarre quand même, l'annonce, et ne laisse jamais fuiter un secret dans sa sortie", () => {
  const dataDir = join(workDir, "cle-perdue");
  const SECRET = "Pa55-ne-doit-jamais-sortir-9137";
  expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
  const { db } = openDatabase(dataDir, { appVersion: "0.0.0", migrations });
  openSecretVault({ db, keyStore: new FileKeyStore(dataDir) }).vault.put(
    "boite:1:password",
    SECRET,
    "password",
  );
  db.close();
  rmSync(join(dataDir, "master.key"));

  const run = Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]);
  const output = run.stdout.toString() + run.stderr.toString();
  expect(run.exitCode).toBe(0);
  expect(output).toMatch(/clé maîtresse/i);
  expect(output).toMatch(/ressaisi/i);
  expect(output).not.toContain(SECRET);
  expect(existsSync(join(dataDir, "master.key"))).toBe(true);
});

test("providers list/models : clé masquée, seuls les modèles de décision ou « à tester » sont proposés", async () => {
  const dataDir = join(workDir, "fournisseurs");
  const KEY = "sk-local-ne-pas-afficher-QRST";
  const fake = startFakeLlm({
    apiKey: KEY,
    models: [{ id: "llama3.1:8b" }, { id: "nomic-embed-text" }, { id: "whisper-1" }],
  });
  try {
    expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
    const { db } = openDatabase(dataDir, { appVersion: "0.0.0", migrations });
    const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
    const p = new ProviderService(db, vault).create({
      name: "Ollama",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: KEY,
    });
    db.close();

    const list = Bun.spawnSync([binary, "providers", "list", "--data-dir", dataDir]);
    expect(list.exitCode).toBe(0);
    expect(list.stdout.toString()).toContain("Ollama");
    expect(list.stdout.toString()).toContain("••••QRST");
    expect(list.stdout.toString() + list.stderr.toString()).not.toContain(KEY);

    const proc = Bun.spawn([binary, "providers", "models", String(p.id), "--data-dir", dataDir], {
      stdout: "pipe",
    });
    expect(await proc.exited).toBe(0);
    const out = await new Response(proc.stdout).text();
    expect(out).toContain("llama3.1:8b");
    expect(out).toContain("à tester");
    expect(out).not.toContain("embed");
    expect(out).not.toContain("whisper");
  } finally {
    fake.stop();
  }
}, 20_000);

test("mailboxes list : état et mot de passe masqué ; « en pause » après perte de la clé", () => {
  const dataDir = join(workDir, "boites");
  const PASSWORD = "imap-ne-doit-jamais-sortir-5521";
  expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
  const { db } = openDatabase(dataDir, { appVersion: "0.0.0", migrations });
  const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
  new MailboxService(db, vault).create({
    name: "Perso",
    host: "imap.exemple.test",
    port: 993,
    security: "tls",
    username: "moi@exemple.test",
    password: PASSWORD,
  });
  db.close();

  const list = Bun.spawnSync([binary, "mailboxes", "list", "--data-dir", dataDir]);
  const out = list.stdout.toString();
  expect(list.exitCode).toBe(0);
  expect(out).toContain("Perso");
  expect(out).toContain("active");
  expect(out + list.stderr.toString()).not.toContain(PASSWORD);

  rmSync(join(dataDir, "master.key"));
  const after = Bun.spawnSync([binary, "mailboxes", "list", "--data-dir", dataDir]);
  expect(after.stdout.toString()).toContain("en pause");

  const unknown = Bun.spawnSync([binary, "mailboxes", "test", "99", "--data-dir", dataDir]);
  expect(unknown.exitCode).not.toBe(0);
  expect(unknown.stderr.toString()).toContain("introuvable");
});

const CODE_RE = /[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/;

/** Lance le binaire et accumule sa sortie au fil de l'eau (pour lire le code de configuration). */
/** Binaires lancés par les tests : tous arrêtés en fin de fichier, même si un test échoue en route. */
const launched = new Set<ReturnType<typeof Bun.spawn>>();
afterAll(() => {
  for (const p of launched) p.kill("SIGKILL");
});

async function startBinary(dataDir: string, extraArgs: string[] = []) {
  const port = freePort();
  const proc = Bun.spawn([binary, "--data-dir", dataDir, "--port", String(port), ...extraArgs], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = { text: "" };
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) out.text += decoder.decode(chunk);
  })();
  await waitForHealth(`http://127.0.0.1:${port}/api/health`);
  for (let i = 0; i < 50 && !out.text.includes("à l'écoute"); i++) await Bun.sleep(20);
  return { proc, base: `http://127.0.0.1:${port}`, logs: () => out.text };
}

async function stop(started: { proc: ReturnType<typeof Bun.spawn>; logs: () => string }): Promise<string> {
  started.proc.kill("SIGTERM");
  await started.proc.exited;
  launched.delete(started.proc);
  return started.logs();
}

test("premier démarrage : code de configuration dans les logs et UI servie à la racine", async () => {
  const dataDir = join(workDir, "premier-demarrage");
  const started = await startBinary(dataDir);
  const page = await fetch(`${started.base}/`);
  expect(page.status).toBe(200);
  expect(page.headers.get("content-type")).toContain("text/html");
  expect(await page.text()).toContain('id="root"');
  const logs = await stop(started);
  expect(logs).toMatch(/code de configuration[^\n]*[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/i);
}, 20_000);

test("--log-format json : chaque ligne du journal est un objet JSON, code de configuration compris", async () => {
  const started = await startBinary(join(workDir, "logs-json"), ["--log-format", "json"]);
  const logs = await stop(started);
  const entries = logs
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { level: string; msg: string });
  expect(entries.some((e) => e.msg.includes("à l'écoute"))).toBe(true);
  expect(entries.some((e) => CODE_RE.test(e.msg))).toBe(true);
}, 20_000);

test("healthcheck : code 0 quand le serveur répond, 1 sinon (utilisé par Docker)", async () => {
  const started = await startBinary(join(workDir, "healthcheck"));
  const port = new URL(started.base).port;
  const ok = Bun.spawnSync([binary, "healthcheck", "--port", port]);
  expect(ok.exitCode).toBe(0);
  await stop(started);
  const down = Bun.spawnSync([binary, "healthcheck", "--port", port]);
  expect(down.exitCode).toBe(1);
}, 20_000);

test("reset-admin : nouveau code, sessions invalidées, Fournisseurs conservés", async () => {
  const dataDir = join(workDir, "reset-admin");
  const second = await startBinary(dataDir);
  const code = second.logs().match(CODE_RE)?.[0];
  const setup = await fetch(`${second.base}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ setupCode: code, password: "mot-de-passe-admin-initial" }),
  });
  expect(setup.status).toBe(201);
  const cookie = setup.headers.get("set-cookie")?.split(";")[0] ?? "";
  const created = await fetch(`${second.base}/api/providers`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ name: "Conservé", kind: "anthropic", apiKey: "sk-ant-1234" }),
  });
  expect(created.status).toBe(201);
  await stop(second);

  const reset = Bun.spawnSync([binary, "reset-admin", "--data-dir", dataDir]);
  expect(reset.exitCode).toBe(0);
  const newCode = reset.stdout.toString().match(CODE_RE)?.[0];
  expect(newCode).toBeDefined();
  expect(newCode).not.toBe(code);

  // Le serveur redémarré émet son propre code : c'est lui qui vaut désormais (l'ancien n'est plus accepté).
  const third = await startBinary(dataDir);
  const thirdCode = third.logs().match(CODE_RE)?.[0];
  expect((await fetch(`${third.base}/api/providers`, { headers: { cookie } })).status).toBe(401);
  const status = (await (await fetch(`${third.base}/api/auth/status`)).json()) as { setupRequired: boolean };
  expect(status.setupRequired).toBe(true);
  const again = await fetch(`${third.base}/api/auth/setup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ setupCode: thirdCode, password: "nouveau-mot-de-passe-admin" }),
  });
  const cookie2 = again.headers.get("set-cookie")?.split(";")[0] ?? "";
  const list = (await (
    await fetch(`${third.base}/api/providers`, { headers: { cookie: cookie2 } })
  ).json()) as {
    name: string;
  }[];
  expect(list.map((p) => p.name)).toEqual(["Conservé"]);
  await stop(third);
}, 40_000);

test("classify : classe un .eml (HTML, accents) avec un Profil et affiche Catégories, scores et justification", async () => {
  const dataDir = join(workDir, "classify");
  const fake = startFakeLlm({
    apiKey: "k",
    models: [
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
    reply: JSON.stringify({
      scores: { pro: 0.7, pro_factures: 0.93, newsletters: 0.02 },
      justification: "Facture EDF de décembre.",
    }),
  });
  try {
    expect(Bun.spawnSync([binary, "--data-dir", dataDir, "--check-only"]).exitCode).toBe(0);
    const { db } = openDatabase(dataDir, { appVersion: "0.0.0", migrations });
    const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
    const providers = new ProviderService(db, vault);
    const provider = providers.create({
      name: "OR",
      kind: "openai-compatible",
      baseUrl: `${fake.url}/v1`,
      apiKey: "k",
    });
    const saved = await new ProfileService(db, providers).create("Perso", {
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
      fallback: null,
      temperature: 0,
      input: DEFAULT_INPUT_SETTINGS,
      instructions: "",
      masking: false,
      threshold: 0.6,
      categories: [
        { id: "pro", name: "Pro", description: "Travail.", parentId: null },
        { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
        { id: "newsletters", name: "Newsletters", description: "Lettres d'information.", parentId: null },
      ],
    });
    db.close();
    if (!saved.ok) throw new Error("Profil non créé");

    const eml = join(import.meta.dir, "fixtures/facture-edf.eml");
    const proc = Bun.spawn(
      [binary, "classify", "--profile", String(saved.profile.id), "--eml", eml, "--data-dir", dataDir],
      { stdout: "pipe", stderr: "pipe" },
    );
    const code = await proc.exited;
    const out = await new Response(proc.stdout).text();
    expect(code).toBe(0);
    expect(out).toContain("Retenues : Pro > Factures");
    expect(out).toContain("Action : déplacer vers Pro/Factures/edf.fr");
    expect(out).toContain("Facture EDF de décembre.");
    expect(out).toMatch(/Pro > Factures\s+0\.93/);

    const sent = fake.requests.at(-1)?.body as { messages: { content: string }[] };
    const user = sent.messages[1]?.content ?? "";
    expect(user).toContain("Sujet : Votre facture de décembre");
    expect(user).toContain("Votre facture de décembre (84,20 €) est disponible.");
    expect(user).not.toContain("<p>");
  } finally {
    fake.stop();
  }
}, 20_000);

// Sous macOS, le mode app installée écrirait dans le trousseau de session réel : ce test tourne sous Linux
// (CI), où le trousseau est absent et le repli sur fichier est vérifié. Le trousseau est testé à part.
test.skipIf(process.platform === "darwin")(
  "app installée : jeton par l'entrée standard, cookie de session, arrêt propre demandé par la coquille",
  async () => {
    const dataDir = join(workDir, "app-installee");
    const port = freePort();
    const token = "f".repeat(64);
    const proc = Bun.spawn([binary, "--data-dir", dataDir, "--port", String(port), "--session-token-stdin"], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    proc.stdin.write(`${token}\n`);
    proc.stdin.flush();
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) {
      const ok = await fetch(`${base}/api/health`, { headers: { "x-desktop-token": token } }).then(
        (r) => r.ok,
        () => false,
      );
      if (ok) break;
      await Bun.sleep(50);
    }
    expect((await fetch(`${base}/api/providers`)).status).toBe(403);
    const session = await fetch(`${base}/__desktop/session?token=${token}`, { redirect: "manual" });
    expect(session.status).toBe(302);
    const cookie = session.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect((await fetch(`${base}/api/providers`, { headers: { cookie } })).status).toBe(200);
    const stop = await fetch(`${base}/__desktop/shutdown`, {
      method: "POST",
      headers: { "x-desktop-token": token },
    });
    expect(stop.status).toBe(202);
    expect(await proc.exited).toBe(0);
    const out = await new Response(proc.stdout).text();
    expect(out).toContain("arrêt demandé par l'app");
    expect(out).not.toContain(token);
  },
  30_000,
);
