// Application complète en mémoire (vraie base SQLite temporaire, vrai coffre) pour tester l'API.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "../../src/app";
import { issueSetupCode } from "../../src/auth/auth-service";
import { openDatabase } from "../../src/db/database";
import { migrations } from "../../src/db/migrations";
import { FileKeyStore } from "../../src/secrets/file-key-store";
import { openSecretVault } from "../../src/secrets/secret-vault";

export function startTestApp(
  opts: { desktopToken?: string; releases?: { repository: string | null; apiBase?: string } } = {},
) {
  const dataDir = mkdtempSync(join(tmpdir(), "mail-sorter-api-"));
  let clock = Date.parse("2026-12-11T10:00:00Z");
  let shutdown = false;
  let setupCode: string | null = null;
  const boot = () => {
    const { db } = openDatabase(dataDir, { appVersion: "1.2.3", migrations });
    const { vault } = openSecretVault({ db, keyStore: new FileKeyStore(dataDir) });
    setupCode = opts.desktopToken ? null : issueSetupCode(db);
    const server = createServer({
      version: "1.2.3",
      dataDir,
      db,
      vault,
      now: () => clock,
      releases: opts.releases ?? { repository: null },
      ...(opts.desktopToken
        ? {
            desktop: {
              token: opts.desktopToken,
              onShutdown: () => {
                shutdown = true;
              },
            },
          }
        : {}),
    });
    return { db, app: server.app, scheduler: server.scheduler, background: server.background };
  };
  let { db, app, scheduler, background } = boot();
  let cookie: string | undefined;
  /**
   * Appel HTTP ; garde le cookie de session comme un navigateur (sauf `anonymous`). Une réponse 202 qui
   * annonce une tâche de fond est suivie jusqu'à la fin de la tâche (sauf `noWait`) : le test reçoit alors
   * le résultat comme une réponse ordinaire (code de la tâche, résultat ou `{ error }`).
   */
  const call = async (
    method: string,
    path: string,
    body?: unknown,
    opts: { anonymous?: boolean; headers?: Record<string, string>; origin?: string; noWait?: boolean } = {},
  ): Promise<{ status: number; text: string; setCookie: string | null; json: any }> => {
    const r = await rawCall(method, path, body, opts);
    if (r.status !== 202 || opts.noWait || !isTask(r.json)) return r;
    return awaitTask(r.json.id);
  };
  const isTask = (j: unknown): j is { id: string } =>
    typeof j === "object" && j !== null && "id" in j && "httpStatus" in j && "progress" in j;
  const awaitTask = async (id: string) => {
    for (;;) {
      const t = await rawCall("GET", `/api/tasks/${id}`);
      if (t.json?.status !== "running") {
        const ok = t.json.httpStatus === 200;
        const json = ok ? t.json.result : { error: t.json.error };
        return { status: t.json.httpStatus as number, text: JSON.stringify(json), setCookie: null, json };
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  const rawCall = async (
    method: string,
    path: string,
    body?: unknown,
    opts: { anonymous?: boolean; headers?: Record<string, string>; origin?: string } = {},
  ) => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (body) headers["content-type"] = "application/json";
    if (cookie && !opts.anonymous) headers.cookie = cookie;
    const res = await app.fetch(
      new Request(`${opts.origin ?? "http://localhost"}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
    const setCookie = res.headers.get("set-cookie");
    if (setCookie && !opts.anonymous) cookie = setCookie.split(";")[0];
    const text = await res.text();
    const isJson = res.headers.get("content-type")?.includes("json");
    return { status: res.status, text, setCookie, json: isJson && text ? JSON.parse(text) : undefined };
  };
  /** Requête multipart (envoi de fichier), avec le cookie de session ; renvoie aussi le corps binaire. */
  const callForm = async (path: string, form: FormData, opts: { noWait?: boolean } = {}) => {
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = cookie;
    const res = await app.fetch(
      new Request(`http://localhost${path}`, { method: "POST", headers, body: form }),
    );
    const text = await res.text();
    const json = res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : undefined;
    if (res.status === 202 && isTask(json) && !opts.noWait) {
      const t = await awaitTask(json.id);
      return { status: t.status, json: t.json };
    }
    return { status: res.status, json };
  };
  /** Requête JSON dont la réponse est binaire (téléchargement). */
  const download = async (path: string, body: unknown) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (cookie) headers.cookie = cookie;
    const res = await app.fetch(
      new Request(`http://localhost${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
    );
    return { status: res.status, headers: res.headers, bytes: new Uint8Array(await res.arrayBuffer()) };
  };
  const PASSWORD = "un-mot-de-passe-admin-solide";
  return {
    dataDir,
    call,
    callForm,
    download,
    PASSWORD,
    /** Planificateur de l'application (les tests appellent `tick()` eux-mêmes). */
    scheduler: () => scheduler,
    /** App installée : la coquille a demandé l'arrêt. */
    shutdownRequested: () => shutdown,
    /** Tâches de fond hors Passages : maintenance, alertes, résumé quotidien. */
    background: () => background(),
    /** Base de l'application (préparation de données de test uniquement). */
    db: () => db,
    get setupCode() {
      return setupCode;
    },
    now() {
      return clock;
    },
    advanceClock(ms: number) {
      clock += ms;
    },
    forgetCookie() {
      cookie = undefined;
    },
    /** Crée le compte admin avec le code de configuration et garde la session. */
    async signIn() {
      return call("POST", "/api/auth/setup", { setupCode, password: PASSWORD });
    },
    /** Redémarre l'application sur le même répertoire de données (ex. après perte de la clé). */
    restart() {
      db.close();
      ({ db, app, scheduler, background } = boot());
    },
    close() {
      db.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** Application avec le compte admin déjà créé et une session ouverte. */
export async function startSignedInApp(opts: Parameters<typeof startTestApp>[0] = {}) {
  const app = startTestApp(opts);
  const r = await app.signIn();
  if (r.status !== 201) throw new Error(`connexion de test impossible : ${r.text}`);
  return app;
}
