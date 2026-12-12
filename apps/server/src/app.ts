import type { Database } from "bun:sqlite";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  buildDecisionRequest,
  categoryPath,
  computeAction,
  type EmailMessage,
  nextSlot,
  type PauseOption,
  PROFILE_TEMPLATES,
  parseProfileContent,
  pauseUntil,
  prepareEmailInput,
  profileFromTemplate,
  validateCron,
} from "@mail-sorter/core";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { AlertService } from "./alerts/alert-service";
import { AttemptLimiter } from "./auth/attempt-limiter";
import { AuthService, SESSION_TTL_MS } from "./auth/auth-service";
import { createBackup, MIN_PASSPHRASE, restoreBackup } from "./backup/backup";
import { RELEASE_REPOSITORY } from "./build-info";
import { CostService } from "./costs/cost-service";
import { ComparisonService } from "./datasets/comparison-service";
import { DatasetImporter } from "./datasets/dataset-import";
import { DatasetService } from "./datasets/dataset-service";
import { Prelabeler } from "./datasets/prelabel";
import { decideEmail } from "./decision/decision-engine";
import { parseEml } from "./decision/parse-eml";
import { DesktopService } from "./desktop/desktop-service";
import { ImprovementService } from "./improvement/improvement-service";
import { JournalService } from "./journal/journal-service";
import { DEFAULT_RETENTION_DAYS, runMaintenance } from "./journal/maintenance";
import { Logger, type LogLevel } from "./logger";
import { testImapConnection } from "./mailboxes/imap-connection";
import { MailboxService } from "./mailboxes/mailbox-service";
import { McpServer } from "./mcp/mcp-server";
import { McpService } from "./mcp/mcp-service";
import { isStep, Onboarding } from "./onboarding";
import { BackfillService } from "./passages/backfill-service";
import { CorrectionService } from "./passages/correction-service";
import { PassageService, profileProviders } from "./passages/passage-service";
import { PreviewService } from "./passages/preview-service";
import { ProfileService } from "./profiles/profile-service";
import { ProfileTransfer } from "./profiles/profile-transfer";
import type { ProviderClient, ProviderConnection } from "./providers/provider-client";
import { ProviderService } from "./providers/provider-service";
import { Scheduler } from "./scheduling/scheduler";
import { SecretNeedsReentryError, type SecretVault } from "./secrets/secret-vault";
import { Settings } from "./settings";
import { type TaskOutcome, TaskService } from "./tasks/task-service";
import { UpdateService } from "./updates/update-service";

export type AppOptions = {
  version: string;
  dataDir: string;
  db: Database;
  vault: SecretVault;
  providerClientFor?: (conn: ProviderConnection) => ProviderClient;
  now?: () => number;
  /** Journal du serveur (muet par défaut, pour les tests). */
  logger?: Logger;
  /**
   * App installée : jeton de session transmis par la coquille Tauri. Il remplace le compte admin ;
   * `onShutdown` est appelé quand la coquille demande l'arrêt.
   */
  desktop?: { token: string; onShutdown: () => void };
  /** Source des nouvelles versions (tests) ; par défaut, le dépôt de la Release et l'API GitHub. */
  releases?: { repository: string | null; apiBase?: string };
};

export const SESSION_COOKIE = "ms_session";
export const DESKTOP_COOKIE = "ms_desktop";

const providerInput = z.object({
  name: z.string().trim().min(1),
  kind: z.enum(["openrouter-decisions", "openai-compatible", "anthropic"]),
  baseUrl: z.string().url().nullish(),
  apiKey: z.string().min(1),
});

const mailboxInput = z.object({
  name: z.string().trim().min(1),
  host: z.string().trim().min(1),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["tls", "starttls"]),
  username: z.string().min(1),
  password: z.string().min(1),
  pinnedFingerprint: z.string().nullish(),
  watchedFolders: z.array(z.string().min(1)).min(1).optional(),
  rootFolder: z.string().nullish(),
  profileId: z.number().int().positive().nullish(),
  passageLimit: z.number().int().min(1).max(500).optional(),
  schedule: z
    .string()
    .superRefine((v, ctx) => {
      const problem = validateCron(v);
      if (problem) ctx.addIssue({ code: "custom", message: problem });
    })
    .optional(),
  simulation: z.boolean().optional(),
  mode: z.enum(["simulation", "review", "auto"]).optional(),
});

/** Application HTTP seule (tests) : voir `createServer` pour récupérer aussi le planificateur. */
export function createApp(opts: AppOptions): Hono {
  return createServer(opts).app;
}

export function createServer({
  version,
  dataDir,
  db,
  vault,
  providerClientFor,
  now,
  logger: givenLogger,
  desktop,
  releases,
}: AppOptions): {
  app: Hono;
  scheduler: Scheduler;
  /** Tâches de fond hors Passages, à chaque tick : maintenance, alertes par webhook, résumé quotidien. */
  background: () => Promise<void>;
} {
  const logger = givenLogger ?? Logger.silent();
  const app = new Hono();
  // Un secret illisible depuis la perte de la clé maîtresse n'est pas une panne : on dit quoi ressaisir.
  app.onError((err, c) => {
    if (err instanceof SecretNeedsReentryError)
      return c.json(
        {
          error:
            "Un identifiant doit être ressaisi (la clé qui protège les secrets a été perdue ou remplacée) : ressaisissez la clé du Fournisseur ou le mot de passe de la Boîte.",
        },
        409,
      );
    console.error(err);
    return c.json({ error: "Erreur interne du serveur." }, 500);
  });
  const auth = new AuthService(db, vault, now);
  const limiter = new AttemptLimiter(now ?? Date.now);
  const settings = new Settings(db, now);
  type Ctx = Context;
  const trustProxy = () => settings.get("security.trustProxy", false);
  // Les en-têtes X-Forwarded-* ne comptent que si l'admin a déclaré un proxy de confiance.
  const isHttps = (c: Ctx) =>
    new URL(c.req.url).protocol === "https:" ||
    (trustProxy() && c.req.header("x-forwarded-proto") === "https");
  const clientKey = (c: Ctx) =>
    trustProxy() ? (c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "direct") : "direct";
  const isLocalHost = (c: Ctx) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);
  const startSession = (c: Ctx, token: string) =>
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
      secure: isHttps(c),
    });
  const tooMany = (c: Ctx) => {
    const wait = limiter.blockedFor(clientKey(c));
    if (!wait) return null;
    c.header("Retry-After", String(wait));
    return c.json({ error: "Trop de tentatives : réessayez plus tard.", retryAfterSeconds: wait }, 429);
  };

  // La restauration est publique tant qu'aucun compte n'existe (elle exige alors le code de configuration).
  if (desktop) {
    // App installée : chaque requête porte le cookie obtenu avec le jeton (ou le jeton en en-tête, pour la
    // coquille), et seule l'adresse locale est acceptée (protection contre le DNS rebinding).
    const sessionValue = randomBytes(32).toString("hex");
    let tokenUsed = false;
    const same = (a: string | undefined, b: string) =>
      Boolean(a) &&
      Buffer.byteLength(a as string) === Buffer.byteLength(b) &&
      timingSafeEqual(Buffer.from(a as string), Buffer.from(b));
    app.use("*", async (c, next) => {
      if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(c.req.url).hostname)) {
        return c.json({ error: "Hôte refusé." }, 403);
      }
      // Le serveur MCP a son propre jeton (Authorization: Bearer), vérifié par sa route.
      if (c.req.path === "/__desktop/session" || c.req.path === "/mcp") return next();
      if (
        same(getCookie(c, DESKTOP_COOKIE), sessionValue) ||
        same(c.req.header("x-desktop-token"), desktop.token)
      ) {
        return next();
      }
      return c.json({ error: "Jeton de l'application requis." }, 403);
    });
    // La webview arrive ici une seule fois, au lancement ; l'adresse ne sert plus ensuite.
    app.get("/__desktop/session", (c) => {
      if (tokenUsed || !same(c.req.query("token"), desktop.token))
        return c.json({ error: "Jeton invalide." }, 403);
      tokenUsed = true;
      setCookie(c, DESKTOP_COOKIE, sessionValue, { httpOnly: true, sameSite: "Strict", path: "/" });
      return c.redirect("/", 302);
    });
    app.post("/__desktop/shutdown", (c) => {
      setTimeout(desktop.onShutdown, 10);
      return c.json({ ok: true }, 202);
    });
  }
  const PUBLIC_API = new Set([
    "/api/health",
    "/api/auth/status",
    "/api/auth/setup",
    "/api/auth/login",
    "/api/backup/restore",
  ]);
  app.use("/api/*", async (c, next) => {
    // App installée : le jeton a déjà été vérifié, il n'y a pas de compte admin.
    if (desktop || PUBLIC_API.has(c.req.path)) return next();
    if (!auth.touchSession(getCookie(c, SESSION_COOKIE)))
      return c.json({ error: "Authentification requise." }, 401);
    return next();
  });

  app.get("/api/auth/status", (c) =>
    c.json(
      desktop
        ? {
            setupRequired: false,
            authenticated: true,
            insecureTransport: false,
            totpEnabled: false,
            desktop: true,
          }
        : {
            setupRequired: !auth.hasAdmin(),
            authenticated: auth.touchSession(getCookie(c, SESSION_COOKIE)),
            insecureTransport: !isHttps(c) && !isLocalHost(c),
            totpEnabled: auth.totpEnabled(),
            desktop: false,
          },
    ),
  );
  app.post("/api/auth/login", async (c) => {
    const blocked = tooMany(c);
    if (blocked) return blocked;
    const body = (await c.req.json().catch(() => ({}))) as { password?: string; totp?: string };
    const r = await auth.login(String(body.password ?? ""), body.totp);
    if (!r.ok) {
      limiter.fail(clientKey(c));
      return r.totpRequired
        ? c.json({ error: "Code de double authentification requis ou invalide.", totpRequired: true }, 401)
        : c.json({ error: "Mot de passe incorrect." }, 401);
    }
    limiter.succeed(clientKey(c));
    startSession(c, r.token);
    return c.json({ ok: true });
  });
  app.post("/api/auth/logout", (c) => {
    auth.closeSession(getCookie(c, SESSION_COOKIE));
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.body(null, 204);
  });
  app.post("/api/auth/setup", async (c) => {
    const blocked = tooMany(c);
    if (blocked) return blocked;
    const body = (await c.req.json().catch(() => ({}))) as { setupCode?: string; password?: string };
    const r = await auth.setup(String(body.setupCode ?? ""), String(body.password ?? ""));
    if (r.ok) {
      startSession(c, r.token);
      return c.json({ ok: true }, 201);
    }
    if (r.reason === "already-done") return c.json({ error: "Le compte administrateur existe déjà." }, 409);
    if (r.reason === "bad-code") {
      limiter.fail(clientKey(c));
      return c.json({ error: "Code de configuration invalide." }, 403);
    }
    return c.json({ error: "Mot de passe trop court (12 caractères minimum)." }, 400);
  });
  const timezone = () => settings.get("general.timezone", "Europe/Paris");
  const costs = new CostService(db, now ?? Date.now, timezone);
  const providers = new ProviderService(db, vault, providerClientFor, costs);
  const mailboxes = new MailboxService(db, vault);
  const profiles = new ProfileService(db, providers, now);
  const passages = new PassageService({
    db,
    vault,
    mailboxes,
    profiles,
    providers,
    now,
    budgetBlock: (ids) => costs.blockedBy(ids),
    // App installée : notification système quand des déplacements attendent une validation.
    onProposals: (mailboxId, n) => {
      const name = mailboxes.get(mailboxId)?.name ?? "une Boîte";
      desktopService?.push({
        title: "Krino",
        body: `${n} email${n > 1 ? "s" : ""} à valider dans ${name}`,
      });
    },
  });
  const backfills = new BackfillService(db, passages, now);
  const corrections = new CorrectionService(db, passages, profiles, now ?? Date.now);
  const previews = new PreviewService(db, passages, profiles, providers);
  const tasks = new TaskService();
  /** Budget atteint pour un Fournisseur du Profil actif de la Boîte : le créneau est sauté. */
  const mailboxBudgetBlock = (mailboxId: number) => {
    const profileId = mailboxes.get(mailboxId)?.profile?.id;
    const profile = profileId ? profiles.get(profileId) : null;
    return profile ? costs.blockedBy(profileProviders(profile.version.content)) : null;
  };
  const scheduler = new Scheduler({
    blockedReason: mailboxBudgetBlock,
    runBackfillBatch: (id) => backfills.runBatch(id),
    db,
    now,
    timezone,
    // Un Passage en échec (IMAP, Boîte non activée…) fait échouer la tâche, avec le message.
    runPassage: async (id) => {
      const r = await passages.run(id);
      if (!r.ok) {
        logger.warn("Passage en échec", { mailboxId: id, status: r.status, reason: r.error });
        throw new Error(r.error);
      }
      const { examined, decided, failed, abandoned, deferred } = r.summary;
      logger.info("Passage terminé", { mailboxId: id, examined, decided, failed, abandoned, deferred });
      return r.summary;
    },
  });
  const journal = new JournalService(db, mailboxes, now ?? Date.now, timezone, costs);
  mailboxes.nextRunFor = (schedule, lastSlotAt) => {
    try {
      return (
        nextSlot(schedule, new Date(lastSlotAt ?? (now ?? Date.now)()), timezone())?.toISOString() ?? null
      );
    } catch {
      return null;
    }
  };

  app.get("/api/health", (c) =>
    c.json({ status: "ok", version, platform: process.platform, arch: process.arch, dataDir }),
  );

  app.post("/api/auth/totp/setup", (c) => c.json(auth.startTotpSetup()));
  app.post("/api/auth/totp/enable", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    return auth.confirmTotp(String(body.code ?? ""))
      ? c.json({ ok: true })
      : c.json({ error: "Code invalide : vérifiez l'heure de votre appareil." }, 400);
  });
  app.delete("/api/auth/totp", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { password?: string };
    return (await auth.disableTotp(String(body.password ?? "")))
      ? c.body(null, 204)
      : c.json({ error: "Mot de passe incorrect." }, 401);
  });

  const general = () => ({
    timezone: timezone(),
    journalRetentionDays: settings.get("journal.retentionDays", DEFAULT_RETENTION_DAYS),
    logLevel: settings.get<LogLevel>("logs.level", "info"),
    showImprovement: settings.get("ui.showImprovement", true),
  });
  app.get("/api/settings/general", (c) => c.json(general()));
  app.put("/api/settings/general", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      timezone?: string;
      journalRetentionDays?: number;
      logLevel?: string;
      showImprovement?: unknown;
    };
    if (body.showImprovement !== undefined && typeof body.showImprovement !== "boolean") {
      return c.json({ error: "Affichage de la rubrique Amélioration : vrai ou faux." }, 400);
    }
    if (body.timezone !== undefined) {
      try {
        new Intl.DateTimeFormat("fr-FR", { timeZone: String(body.timezone) });
      } catch {
        return c.json({ error: "Fuseau horaire inconnu (ex. Europe/Paris)." }, 400);
      }
    }
    if (
      body.journalRetentionDays !== undefined &&
      (!Number.isInteger(body.journalRetentionDays) ||
        body.journalRetentionDays < 7 ||
        body.journalRetentionDays > 3650)
    ) {
      return c.json({ error: "Rétention du journal : entre 7 et 3650 jours." }, 400);
    }
    if (body.logLevel !== undefined && !["debug", "info", "warn", "error"].includes(String(body.logLevel))) {
      return c.json({ error: "Niveau de journal : debug, info, warn ou error." }, 400);
    }
    if (body.logLevel !== undefined) settings.set("logs.level", body.logLevel);
    if (typeof body.showImprovement === "boolean") settings.set("ui.showImprovement", body.showImprovement);
    if (body.timezone !== undefined) settings.set("general.timezone", body.timezone);
    if (body.journalRetentionDays !== undefined)
      settings.set("journal.retentionDays", body.journalRetentionDays);
    return c.json(general());
  });
  app.get("/api/scheduler", (c) => c.json(scheduler.status()));
  app.post("/api/scheduler/pause", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { duration?: string };
    if (!["1h", "tomorrow", "indefinite"].includes(String(body.duration))) {
      return c.json({ error: "Durée attendue : 1h, tomorrow ou indefinite." }, 400);
    }
    scheduler.pause(pauseUntil(body.duration as PauseOption, new Date((now ?? Date.now)()), timezone()));
    return c.json(scheduler.status());
  });
  app.post("/api/scheduler/resume", (c) => {
    scheduler.resume();
    return c.json(scheduler.status());
  });

  app.get("/api/settings/security", (c) => c.json({ trustProxy: trustProxy() }));
  app.put("/api/settings/security", async (c) => {
    const parsed = z.object({ trustProxy: z.boolean() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Réglage invalide" }, 400);
    settings.set("security.trustProxy", parsed.data.trustProxy);
    return c.json({ trustProxy: parsed.data.trustProxy });
  });

  app.get("/api/providers", (c) => c.json(providers.list()));
  app.post("/api/providers", async (c) => {
    const parsed = providerInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Fournisseur invalide", issues: parsed.error.issues }, 400);
    return c.json(providers.create(parsed.data), 201);
  });

  app.get("/api/providers/:id", (c) => {
    const p = providers.get(Number(c.req.param("id")));
    return p ? c.json(p) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.patch("/api/providers/:id", async (c) => {
    const parsed = providerInput
      .partial()
      .omit({ kind: true })
      .extend({
        limits: z
          .object({
            perMinute: z.number().int().min(1).max(10_000),
            concurrency: z.number().int().min(1).max(64),
          })
          .nullable()
          .optional(),
        monthlyBudget: z.number().min(0).max(1_000_000).nullable().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modification invalide", issues: parsed.error.issues }, 400);
    const p = providers.update(Number(c.req.param("id")), parsed.data);
    return p ? c.json(p) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.delete("/api/providers/:id", (c) =>
    providers.remove(Number(c.req.param("id")))
      ? c.body(null, 204)
      : c.json({ error: "Fournisseur introuvable" }, 404),
  );

  const modelBody = z.object({ model: z.string().min(1) });
  app.post("/api/providers/:id/test", async (c) => {
    const parsed = modelBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modèle à tester manquant" }, 400);
    const result = await providers.testCall(Number(c.req.param("id")), parsed.data.model);
    return result ? c.json(result) : c.json({ error: "Fournisseur introuvable" }, 404);
  });
  app.get("/api/providers/:id/models", async (c) => {
    const models = await providers.models(Number(c.req.param("id")));
    return models ? c.json(models) : c.json({ error: "Fournisseur introuvable" }, 404);
  });

  app.post("/api/providers/:id/models/validate", async (c) => {
    const parsed = modelBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modèle à valider manquant" }, 400);
    const result = await providers.validateModel(Number(c.req.param("id")), parsed.data.model);
    if (!result) return c.json({ error: "Fournisseur introuvable" }, 404);
    return result.ok ? c.json(result) : c.json(result, 422);
  });

  app.get("/api/mailboxes", (c) => c.json(mailboxes.list()));
  app.post("/api/mailboxes", async (c) => {
    const parsed = mailboxInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Boîte invalide", issues: parsed.error.issues }, 400);
    return c.json(mailboxes.create(parsed.data), 201);
  });
  app.post("/api/mailboxes/test", async (c) => {
    const parsed = mailboxInput.omit({ name: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Réglages invalides", issues: parsed.error.issues }, 400);
    const { username, ...rest } = parsed.data;
    return c.json(await testImapConnection({ ...rest, user: username }));
  });
  app.post("/api/mailboxes/:id/test", async (c) => {
    const result = await mailboxes.test(Number(c.req.param("id")));
    return result ? c.json(result) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.post("/api/mailboxes/:id/activate", async (c) => {
    const r = await passages.activate(Number(c.req.param("id")));
    return r.ok ? c.json({ simulation: r.simulation, mode: r.mode }) : c.json({ error: r.error }, r.status);
  });
  // « Trier maintenant » : tâche de fond (l'interface suit la progression et peut l'arrêter). Même file que
  // la Planification : jamais deux Passages simultanés sur une Boîte.
  app.post("/api/mailboxes/:id/passages", (c) => {
    const id = Number(c.req.param("id"));
    // La tâche démarre au tour suivant : on vérifie aussi les tâches lancées mais pas encore en file.
    if (scheduler.busy(id) || tasks.running("passage", id))
      return c.json({ error: "Un Passage est déjà en cours pour cette Boîte." }, 409);
    const task = tasks.start({ kind: "passage", label: "Tri", mailboxId: id }, async (control) => {
      let out: TaskOutcome = { ok: false, status: 409, error: "Passage impossible." };
      const r = await scheduler.runNow(id, async () => {
        const res = await passages.run(id, control);
        out = res.ok
          ? { ok: true, result: res.summary }
          : { ok: false, status: res.status, error: res.error };
        return res.ok ? res.summary : null;
      });
      return r.ok ? out : { ok: false, status: 409, error: r.error };
    });
    return c.json(task, 202);
  });
  // Serveur MCP : Claude (ou un autre client) conçoit les règles de tri. Désactivé par défaut ; chaque client
  // a son jeton, créé et révoqué dans Réglages > Connexions IA.
  const improvement = new ImprovementService(db, profiles, now ?? Date.now);
  const mcp = new McpService(db, settings, now);
  app.post("/mcp", async (c) => {
    if (!mcp.enabled())
      return c.json({ error: "Le serveur MCP est désactivé (Réglages > Connexions IA)." }, 403);
    const bearer = c.req.header("authorization")?.replace(/^Bearer\s+/i, "");
    const token = mcp.verify(bearer);
    if (!token) {
      c.header("WWW-Authenticate", 'Bearer realm="krino"');
      return c.json({ error: "Jeton MCP invalide ou révoqué." }, 401);
    }
    const body = await c.req.json().catch(() => undefined);
    if (body === undefined)
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON illisible." } }, 400);
    const server = new McpServer({
      profiles,
      providers,
      mailboxes,
      previews,
      improvement,
      log: (tool, ok, detail) => mcp.log(token.id, tool, ok, detail),
    });
    const reply = await server.handle(body);
    return reply === null ? c.body(null, 202) : c.json(reply);
  });
  app.get("/mcp", (c) => c.json({ error: "Flux SSE non proposé : utilisez POST." }, 405));
  app.get("/api/mcp", (c) =>
    c.json({
      enabled: mcp.enabled(),
      tokens: mcp.tokens(),
      events: mcp.events(30),
      // Pour la configuration du client : binaire (passerelle stdio de l'app installée) et données.
      bridge: desktop ? { command: process.execPath, dataDir: dataDir ?? null } : null,
    }),
  );
  app.put("/api/mcp", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown };
    if (typeof body.enabled !== "boolean") return c.json({ error: "« enabled » attendu." }, 400);
    mcp.setEnabled(body.enabled);
    return c.json({ enabled: mcp.enabled() });
  });
  app.post("/api/mcp/tokens", async (c) => {
    const name = String(((await c.req.json().catch(() => ({}))) as { name?: unknown }).name ?? "").trim();
    if (!name || name.length > 60)
      return c.json({ error: "Nom du jeton requis (60 caractères au plus)." }, 400);
    return c.json(mcp.createToken(name), 201);
  });
  app.delete("/api/mcp/tokens/:id", (c) =>
    mcp.revoke(Number(c.req.param("id")))
      ? c.json({ ok: true })
      : c.json({ error: "Jeton introuvable." }, 404),
  );
  app.get("/api/tasks", (c) => c.json(tasks.list()));
  app.get("/api/tasks/:id", (c) => {
    const t = tasks.get(c.req.param("id"));
    return t ? c.json(t) : c.json({ error: "Tâche introuvable (terminée depuis longtemps ?)." }, 404);
  });
  app.post("/api/tasks/:id/cancel", (c) => {
    const t = tasks.cancel(c.req.param("id"));
    return t ? c.json(t) : c.json({ error: "Tâche introuvable." }, 404);
  });
  // Sortie du Mode simulation : passe par la file de la Boîte (une seule connexion IMAP à la fois).
  const viaQueue = async <T>(id: number, work: () => Promise<T>) => {
    let out: T | undefined;
    const r = await scheduler.runNow(id, async () => {
      out = await work();
      return out;
    });
    return r.ok ? { ok: true as const, value: out as T } : { ok: false as const, error: r.error };
  };
  const backfillInput = z.object({
    since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ"),
    batchSize: z.number().int().min(1).max(500).optional(),
    pauseSeconds: z.number().int().min(0).max(3600).optional(),
  });
  // L'estimation et le lancement ouvrent une connexion IMAP : ils passent par la file de la Boîte.
  app.post("/api/mailboxes/:id/backfill/estimate", async (c) => {
    const id = Number(c.req.param("id"));
    const parsed = backfillInput.pick({ since: true }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Période invalide", issues: parsed.error.issues }, 400);
    const q = await viaQueue(id, () => backfills.estimate(id, parsed.data.since));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json(q.value.estimate) : c.json({ error: q.value.error }, q.value.status);
  });
  app.post("/api/mailboxes/:id/backfill", async (c) => {
    const id = Number(c.req.param("id"));
    const parsed = backfillInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Rattrapage invalide", issues: parsed.error.issues }, 400);
    const q = await viaQueue(id, () => backfills.create(id, parsed.data));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json(q.value.backfill, 201) : c.json({ error: q.value.error }, q.value.status);
  });
  app.get("/api/mailboxes/:id/backfill", (c) => c.json(backfills.latest(Number(c.req.param("id")))));
  for (const action of ["pause", "resume", "cancel"] as const) {
    app.post(`/api/backfills/:id/${action}`, (c) => {
      const b = backfills[action](Number(c.req.param("id")));
      return b ? c.json(b) : c.json({ error: "Rattrapage introuvable." }, 404);
    });
  }
  app.post("/api/mailboxes/:id/resume", (c) => {
    const id = Number(c.req.param("id"));
    passages.resume(id);
    const m = mailboxes.get(id);
    return m ? c.json(m) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.get("/api/failed-emails", (c) => c.json(passages.failedEmails()));
  app.post("/api/failed-emails/retry", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { mailboxId?: number; emailKey?: string };
    const id = Number(body.mailboxId);
    if (!passages.resetFailed(id, String(body.emailKey ?? "")))
      return c.json({ error: "Email en échec introuvable." }, 404);
    // Relance immédiate : un Passage, par la file de la Boîte.
    const q = await viaQueue(id, () => passages.run(id));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json(q.value.summary) : c.json({ error: q.value.error }, q.value.status);
  });
  app.get("/api/mailboxes/:id/simulated", async (c) => {
    const id = Number(c.req.param("id"));
    const q = await viaQueue(id, () => passages.simulated(id));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json(q.value.items) : c.json({ error: q.value.error }, q.value.status);
  });
  app.post("/api/mailboxes/:id/apply-simulated", async (c) => {
    const id = Number(c.req.param("id"));
    const body = (await c.req.json().catch(() => ({}))) as { ids?: number[] };
    const ids = Array.isArray(body.ids) ? body.ids.map(Number) : undefined;
    const q = await viaQueue(id, () => passages.applySimulated(id, ids));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json(q.value.summary) : c.json({ error: q.value.error }, q.value.status);
  });
  app.get("/api/decisions", (c) => {
    const q = c.req.query();
    return c.json(
      journal.list({
        mailboxId: q.mailboxId ? Number(q.mailboxId) : undefined,
        category: q.category,
        action: q.action,
        status: q.status,
        from: q.from,
        to: q.to,
        q: q.q,
        view:
          q.view === "pending" || q.view === "review" || q.view === "sorted" || q.view === "kept"
            ? q.view
            : undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
    );
  });
  app.get("/api/decisions/:id", (c) => {
    const d = journal.get(Number(c.req.param("id")));
    return d ? c.json(d) : c.json({ error: "Décision introuvable." }, 404);
  });
  app.post("/api/decisions/:id/undo", async (c) => {
    const id = Number(c.req.param("id"));
    const decision = journal.get(id);
    if (!decision) return c.json({ error: "Décision introuvable." }, 404);
    const q = await viaQueue(decision.mailbox.id, () => passages.undo(id));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json({ ok: true }) : c.json({ error: q.value.error }, q.value.status);
  });
  // Aperçu du tri sur les derniers emails, sans rien déplacer ni enregistrer (premier lancement).
  app.post("/api/mailboxes/:id/preview", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { profileId?: unknown; limit?: unknown };
    if (typeof body.profileId !== "number") return c.json({ error: "« profileId » attendu." }, 400);
    const id = Number(c.req.param("id"));
    const profileId = body.profileId;
    const task = tasks.start({ kind: "preview", label: "Aperçu", mailboxId: id }, async (control) => {
      const r = await previews.preview(id, profileId, Number(body.limit ?? 10), control);
      return r.ok
        ? { ok: true, result: { folder: r.folder, items: r.items } }
        : { ok: false, status: r.status, error: r.error };
    });
    return c.json(task, 202);
  });
  // « Ranger ailleurs » depuis l'Activité, et son annulation.
  // File de validation (mode Avec validation) : accepter applique l'Action enregistrée, après vérification
  // que l'email est toujours là ; refuser laisse l'email en place et devient une Correction.
  const proposalIds = z.object({ ids: z.array(z.number().int()).min(1).max(500) });
  app.get("/api/proposals/count", (c) =>
    c.json(
      db.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM decisions WHERE status = 'proposed'").get() ?? {
        n: 0,
      },
    ),
  );
  app.post("/api/proposals/accept", async (c) => {
    const parsed = proposalIds.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Propositions attendues (ids)." }, 400);
    const rows = db
      .query<{ id: number; mailbox_id: number }, number[]>(
        `SELECT id, mailbox_id FROM decisions WHERE status = 'proposed' AND id IN (${parsed.data.ids.map(() => "?").join(",")})`,
      )
      .all(...parsed.data.ids);
    const total = {
      applied: 0,
      kept: 0,
      movedByUser: 0,
      failed: 0,
      stale: parsed.data.ids.length - rows.length,
    };
    for (const mailboxId of [...new Set(rows.map((r) => r.mailbox_id))]) {
      const ids = rows.filter((r) => r.mailbox_id === mailboxId).map((r) => r.id);
      const q = await viaQueue(mailboxId, () => passages.applySimulated(mailboxId, ids, "proposed"));
      if (!q.ok) return c.json({ error: q.error }, 409);
      if (!q.value.ok) return c.json({ error: q.value.error }, q.value.status);
      for (const k of ["applied", "kept", "movedByUser", "failed"] as const) total[k] += q.value.summary[k];
    }
    return c.json(total);
  });
  app.post("/api/proposals/reject", async (c) => {
    const parsed = proposalIds.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Propositions attendues (ids)." }, 400);
    const result = { rejected: 0, failed: 0, errors: [] as string[] };
    for (const id of parsed.data.ids) {
      const status = db
        .query<{ status: string }, [number]>("SELECT status FROM decisions WHERE id = ?")
        .get(id);
      if (status?.status !== "proposed") continue;
      const r = await corrections.correct(id, null);
      if (r.ok) result.rejected++;
      else {
        result.failed++;
        result.errors.push(r.error);
      }
    }
    return c.json(result);
  });
  app.post("/api/decisions/:id/correct", async (c) => {
    const id = Number(c.req.param("id"));
    const decision = journal.get(id);
    if (!decision) return c.json({ error: "Décision introuvable." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { categoryId?: unknown };
    if (body.categoryId !== null && typeof body.categoryId !== "string")
      return c.json(
        { error: "« categoryId » attendu (identifiant de Catégorie, ou null pour rester)." },
        400,
      );
    const categoryId = body.categoryId;
    const q = await viaQueue(decision.mailbox.id, () => corrections.correct(id, categoryId));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json({ ok: true }) : c.json({ error: q.value.error }, q.value.status);
  });
  app.post("/api/decisions/:id/correct/undo", async (c) => {
    const id = Number(c.req.param("id"));
    const decision = journal.get(id);
    if (!decision) return c.json({ error: "Décision introuvable." }, 404);
    const q = await viaQueue(decision.mailbox.id, () => corrections.undo(id));
    if (!q.ok) return c.json({ error: q.error }, 409);
    return q.value.ok ? c.json({ ok: true }) : c.json({ error: q.value.error }, q.value.status);
  });
  app.get("/api/dashboard", (c) => c.json(journal.dashboard()));
  app.get("/api/improvement", (c) => c.json(improvement.list()));
  // App installée : état du menu de l'icône, notifications système, préférences, « Trier maintenant ».
  const desktopService = desktop
    ? new DesktopService({
        db,
        settings,
        scheduler,
        alerts: () => alerts,
        now: now ?? Date.now,
        startOfToday: () => journal.startOfToday(),
        timezone,
      })
    : null;
  if (desktopService) {
    app.get("/api/desktop/tray", (c) => c.json(desktopService.tray()));
    app.get("/api/desktop/notifications", (c) => c.json(desktopService.take()));
    app.get("/api/desktop/autostart", (c) => c.json(desktopService.autostart()));
    app.put("/api/desktop/autostart", async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown };
      if (typeof body.enabled !== "boolean")
        return c.json({ error: "« enabled » attendu (vrai ou faux)." }, 400);
      return c.json(desktopService.setAutostart(body.enabled));
    });
    app.post("/api/desktop/tray-hint", (c) => {
      desktopService.markTrayHint();
      return c.json({ ok: true });
    });
    app.post("/api/passages/run-all", (c) => c.json(desktopService.runAll()));
  }
  const alerts = new AlertService({
    db,
    vault,
    settings,
    mailboxes,
    providers,
    logger,
    version,
    now: now ?? Date.now,
    timezone,
    startOfToday: () => journal.startOfToday(),
    ...(desktopService ? { desktopNotifications: desktopService } : {}),
  });
  // Sauvegarde complète, restauration et rotation de la clé : ré-authentification exigée (mot de passe + TOTP).
  // Dans l'app installée, pas de compte admin : c'est la session du système qui protège l'accès.
  const reauth = z.object({
    password: desktop ? z.string().optional() : z.string().min(1),
    totpCode: z.string().optional(),
  });
  const reauthOk = (password: string | undefined, totpCode: string | undefined) =>
    desktop ? Promise.resolve(true) : auth.verifyAdmin(password ?? "", totpCode);
  const refuseReauth = (c: Ctx) => {
    limiter.fail(clientKey(c));
    return c.json({ error: "Mot de passe (ou code de double authentification) incorrect." }, 403);
  };
  app.post("/api/backup", async (c) => {
    const blocked = tooMany(c);
    if (blocked) return blocked;
    const parsed = reauth.extend({ passphrase: z.string() }).safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Mot de passe et phrase de passe requis." }, 400);
    if (!(await reauthOk(parsed.data.password, parsed.data.totpCode))) return refuseReauth(c);
    if (parsed.data.passphrase.length < MIN_PASSPHRASE) {
      return c.json({ error: `Phrase de passe trop courte (${MIN_PASSPHRASE} caractères minimum).` }, 400);
    }
    const file = createBackup({ db, vault, passphrase: parsed.data.passphrase, appVersion: version, now });
    const stamp = new Date((now ?? Date.now)()).toISOString().slice(0, 16).replace(/[-:T]/g, "");
    logger.info("Sauvegarde complète créée", { bytes: file.length });
    return c.body(file.buffer as ArrayBuffer, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="krino-${stamp}.msbackup"`,
      "cache-control": "no-store",
    });
  });
  app.post("/api/backup/restore", async (c) => {
    const blocked = tooMany(c);
    if (blocked) return blocked;
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    const passphrase = typeof form?.passphrase === "string" ? form.passphrase : "";
    if (!(file instanceof File) || !passphrase)
      return c.json({ error: "Fichier de sauvegarde et phrase de passe requis." }, 400);
    if (desktop) {
      // App installée : le jeton suffit.
    } else if (auth.hasAdmin()) {
      // Installation en service : session et ré-authentification.
      if (!auth.touchSession(getCookie(c, SESSION_COOKIE)))
        return c.json({ error: "Authentification requise." }, 401);
      const ok = await auth.verifyAdmin(
        String(form?.password ?? ""),
        String(form?.totpCode ?? "") || undefined,
      );
      if (!ok) return refuseReauth(c);
    } else if (!auth.setupCodeOk(String(form?.setupCode ?? ""))) {
      limiter.fail(clientKey(c));
      return c.json({ error: "Code de configuration invalide." }, 403);
    }
    const sched = scheduler.status();
    if (sched.running.length || sched.queued.length) {
      return c.json({ error: "Un Passage est en cours : réessayez dans un instant." }, 409);
    }
    const workDir = mkdtempSync(join(dataDir, "restauration-"));
    try {
      const r = restoreBackup({
        db,
        vault,
        file: new Uint8Array(await file.arrayBuffer()),
        passphrase,
        appVersion: version,
        workDir,
      });
      if (!r.ok) return c.json({ error: r.error }, 400);
      // Le code de configuration ne sert plus si la sauvegarde apporte un compte admin.
      if (auth.hasAdmin()) auth.forgetSetupCode();
      logger.info("Sauvegarde restaurée", { fromVersion: r.info.appVersion, secrets: r.info.secrets });
      // Toutes les sessions sont fermées : on se reconnecte avec le mot de passe de la sauvegarde.
      return c.json({ ok: true, ...r.info });
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
  });
  app.post("/api/security/rotate-key", async (c) => {
    const blocked = tooMany(c);
    if (blocked) return blocked;
    const parsed = reauth.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Mot de passe requis." }, 400);
    if (!(await reauthOk(parsed.data.password, parsed.data.totpCode))) return refuseReauth(c);
    vault.rotate();
    logger.info("Clé maîtresse renouvelée");
    return c.json({ ok: true });
  });
  const updates = new UpdateService({
    settings,
    version,
    repository: releases ? releases.repository : RELEASE_REPOSITORY,
    apiBase: releases?.apiBase ?? "https://api.github.com",
    now: now ?? Date.now,
    logger,
  });
  app.get("/api/updates", (c) => c.json(updates.view()));
  app.post("/api/updates/check", async (c) => c.json(await updates.check(true)));
  app.get("/api/settings/updates", (c) => c.json({ enabled: updates.enabled() }));
  app.put("/api/settings/updates", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { enabled?: unknown };
    if (typeof body.enabled !== "boolean")
      return c.json({ error: "« enabled » attendu (vrai ou faux)." }, 400);
    return c.json(updates.setEnabled(body.enabled));
  });
  app.get("/api/alerts", (c) => c.json(alerts.current()));
  app.get("/api/settings/alerts", (c) => c.json(alerts.settingsView()));
  const alertSettingsInput = z.object({
    webhookUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    summary: z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23) }).optional(),
  });
  app.put("/api/settings/alerts", async (c) => {
    const parsed = alertSettingsInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return c.json({ error: "Réglages d'alerte invalides", issues: parsed.error.issues }, 400);
    const r = alerts.update(parsed.data);
    return r.ok ? c.json(alerts.settingsView()) : c.json({ error: r.error }, 400);
  });
  app.post("/api/alerts/webhook/test", async (c) => c.json(await alerts.test()));
  app.get("/api/costs", (c) => {
    const from = c.req.query("from");
    const to = c.req.query("to");
    return c.json(costs.report(from || undefined, to || undefined));
  });
  app.get("/api/providers/:id/prices", (c) => c.json(costs.prices(Number(c.req.param("id")))));
  const priceInput = z.object({
    model: z.string().min(1).max(200),
    price: z
      .object({
        inputPerMillion: z.number().min(0).max(10_000),
        outputPerMillion: z.number().min(0).max(10_000),
      })
      .nullable(),
  });
  app.post("/api/providers/:id/prices", async (c) => {
    const id = Number(c.req.param("id"));
    if (!providers.get(id)) return c.json({ error: "Fournisseur introuvable" }, 404);
    const parsed = priceInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Prix invalide", issues: parsed.error.issues }, 400);
    costs.setPrice(id, parsed.data.model, parsed.data.price);
    return c.json(costs.prices(id));
  });
  app.get("/api/mailboxes/:id/decisions", (c) => c.json(passages.journal(Number(c.req.param("id")))));
  app.get("/api/mailboxes/:id", (c) => {
    const m = mailboxes.get(Number(c.req.param("id")));
    return m ? c.json(m) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.patch("/api/mailboxes/:id", async (c) => {
    const parsed = mailboxInput.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      const message = parsed.error.issues.map((i) => i.message).join(" ");
      return c.json({ error: `Modification invalide : ${message}`, issues: parsed.error.issues }, 400);
    }
    if (parsed.data.profileId && !profiles.exists(parsed.data.profileId)) {
      return c.json({ error: "Profil introuvable." }, 400);
    }
    const m = mailboxes.update(Number(c.req.param("id")), parsed.data);
    return m ? c.json(m) : c.json({ error: "Boîte introuvable" }, 404);
  });
  app.delete("/api/mailboxes/:id", (c) =>
    mailboxes.remove(Number(c.req.param("id")))
      ? c.body(null, 204)
      : c.json({ error: "Boîte introuvable" }, 404),
  );

  const profileBody = z.object({
    name: z.string().trim().min(1),
    content: z.record(z.string(), z.unknown()),
  });
  const datasets = new DatasetService(db, profiles, now);
  app.get("/api/datasets", (c) => c.json(datasets.list()));
  const datasetInput = z.object({
    name: z.string().trim().min(1).max(200),
    profileId: z.number().int().nullable(),
  });
  app.post("/api/datasets", async (c) => {
    const parsed = datasetInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Nom et Profil de référence requis." }, 400);
    if (parsed.data.profileId !== null && !profiles.exists(parsed.data.profileId))
      return c.json({ error: "Profil introuvable." }, 400);
    return c.json(datasets.create(parsed.data.name, parsed.data.profileId), 201);
  });
  app.patch("/api/datasets/:id", async (c) => {
    const parsed = datasetInput.partial().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Modification invalide." }, 400);
    const d = datasets.update(Number(c.req.param("id")), parsed.data);
    return d ? c.json(d) : c.json({ error: "Jeu de données introuvable." }, 404);
  });
  app.delete("/api/datasets/:id", (c) =>
    datasets.remove(Number(c.req.param("id")))
      ? c.body(null, 204)
      : c.json({ error: "Jeu de données introuvable." }, 404),
  );
  const prelabeler = new Prelabeler(datasets, profiles, providers, (ids) => costs.blockedBy(ids), logger);
  app.get("/api/datasets/:id", (c) => {
    const id = Number(c.req.param("id"));
    const d = datasets.get(id);
    return d
      ? c.json({ ...d, prelabel: prelabeler.state(id) })
      : c.json({ error: "Jeu de données introuvable." }, 404);
  });
  app.post("/api/datasets/:id/prelabel", async (c) => {
    const id = Number(c.req.param("id"));
    const d = datasets.get(id);
    if (!d) return c.json({ error: "Jeu de données introuvable." }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { profileId?: number };
    const r = prelabeler.start(id, Number(body.profileId ?? d.profile?.id));
    return r.ok
      ? c.json({ ...datasets.get(id), prelabel: r.state }, 202)
      : c.json({ error: r.error }, r.status);
  });
  app.get("/api/datasets/:id/columns", (c) => {
    const sheet = datasets.sheet(Number(c.req.param("id")));
    return sheet ? c.json(sheet.columns) : c.json({ error: "Jeu de données introuvable." }, 404);
  });
  app.get("/api/datasets/:id/rows", (c) => {
    const s = datasets.sheet(Number(c.req.param("id")));
    return s ? c.json(s) : c.json({ error: "Jeu de données introuvable." }, 404);
  });
  app.post("/api/datasets/:id/import/files", async (c) => {
    const id = Number(c.req.param("id"));
    if (!datasets.get(id)) return c.json({ error: "Jeu de données introuvable." }, 404);
    const form = await c.req.parseBody({ all: true }).catch(() => null);
    const raw = form?.files;
    const files = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => f instanceof File);
    if (files.length === 0) return c.json({ error: "Aucun fichier .eml ou .mbox reçu." }, 400);
    const loaded = await Promise.all(
      files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
    );
    return c.json(
      tasks.start({ kind: "import", label: "Import de fichiers" }, async (control) => ({
        ok: true,
        result: await datasets.importFiles(id, loaded, control),
      })),
      202,
    );
  });
  const importer = new DatasetImporter(db, datasets, passages, viaQueue);
  const reply = (
    c: Ctx,
    r: { ok: true; result: unknown } | { ok: false; status: 400 | 404 | 409 | 502; error: string },
  ) => (r.ok ? c.json(r.result) : c.json({ error: r.error }, r.status));
  const mailboxImport = z.object({
    mailboxId: z.number().int(),
    folder: z.string().min(1),
    since: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    before: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    perSenderCap: z.number().int().min(1).max(1000).optional(),
    limit: z.number().int().min(1).max(2000).default(200),
  });
  app.post("/api/datasets/:id/import/mailbox", async (c) => {
    const id = Number(c.req.param("id"));
    if (!datasets.get(id)) return c.json({ error: "Jeu de données introuvable." }, 404);
    const parsed = mailboxImport.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Import invalide", issues: parsed.error.issues }, 400);
    const o = parsed.data;
    return c.json(
      tasks.start({ kind: "import", label: "Import depuis la Boîte", mailboxId: o.mailboxId }, (control) =>
        importer.fromMailbox(id, o, control),
      ),
      202,
    );
  });
  const searchImport = z.object({
    mailboxId: z.number().int(),
    folder: z.string().min(1),
    query: z.string().trim().min(2).max(200),
    limit: z.number().int().min(1).max(2000).default(200),
  });
  app.post("/api/datasets/:id/import/search", async (c) => {
    const id = Number(c.req.param("id"));
    if (!datasets.get(id)) return c.json({ error: "Jeu de données introuvable." }, 404);
    const parsed = searchImport.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Recherche invalide", issues: parsed.error.issues }, 400);
    const o = parsed.data;
    return c.json(
      tasks.start({ kind: "import", label: "Import par recherche", mailboxId: o.mailboxId }, (control) =>
        importer.fromSearch(id, o, control),
      ),
      202,
    );
  });
  const decisionsImport = z.object({
    items: z
      .array(z.object({ decisionId: z.number().int(), labels: z.array(z.string()).optional() }))
      .min(1)
      .max(500),
  });
  app.post("/api/datasets/:id/import/decisions", async (c) => {
    const id = Number(c.req.param("id"));
    if (!datasets.get(id)) return c.json({ error: "Jeu de données introuvable." }, 404);
    const parsed = decisionsImport.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Décisions à importer invalides." }, 400);
    return reply(c, await importer.fromDecisions(id, parsed.data.items));
  });
  app.put("/api/datasets/:id/emails/:emailId", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { labels?: unknown } | null;
    const labels = body?.labels;
    if (labels !== null && !(Array.isArray(labels) && labels.every((l) => typeof l === "string"))) {
      return c.json({ error: "Étiquettes attendues : liste d'identifiants de Catégories, ou null." }, 400);
    }
    const r = datasets.label(
      Number(c.req.param("id")),
      Number(c.req.param("emailId")),
      labels as string[] | null,
    );
    return r.ok ? c.json(r.row) : c.json({ error: r.error }, r.status);
  });
  app.post("/api/datasets/:id/emails/:emailId/accept", (c) => {
    const r = datasets.acceptSuggestion(Number(c.req.param("id")), Number(c.req.param("emailId")));
    return r.ok ? c.json(r.row) : c.json({ error: r.error }, r.status);
  });
  app.delete("/api/datasets/:id/emails/:emailId", (c) =>
    datasets.removeEmail(Number(c.req.param("id")), Number(c.req.param("emailId")))
      ? c.body(null, 204)
      : c.json({ error: "Email introuvable." }, 404),
  );
  app.post("/api/profiles/:id/pins", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { datasetEmailId?: number };
    const r = await datasets.pin(Number(c.req.param("id")), Number(body.datasetEmailId));
    return r.ok
      ? c.json(r.profile)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  app.delete("/api/profiles/:id/pins/:emailId", async (c) => {
    const r = await datasets.unpin(Number(c.req.param("id")), Number(c.req.param("emailId")));
    return r.ok
      ? c.json(r.profile)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  const comparisons = new ComparisonService(db, datasets, profiles, providers, costs, logger, now);
  const comparisonInput = z.object({
    profiles: z
      .array(z.object({ profileId: z.number().int(), version: z.number().int().optional() }))
      .min(1)
      .max(8),
    passes: z.number().int().min(1).max(5).optional(),
  });
  app.post("/api/datasets/:id/comparisons", async (c) => {
    const parsed = comparisonInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Choisissez de 1 à 8 Profils." }, 400);
    const r = comparisons.start(Number(c.req.param("id")), parsed.data.profiles, parsed.data.passes ?? 1);
    return r.ok ? c.json(r.comparison, 202) : c.json({ error: r.error }, r.status);
  });
  app.get("/api/datasets/:id/comparisons", (c) => c.json(comparisons.list(Number(c.req.param("id")))));
  app.get("/api/comparisons/:id", (c) => {
    const r = comparisons.get(Number(c.req.param("id")));
    return r ? c.json(r) : c.json({ error: "Comparaison introuvable." }, 404);
  });
  app.get("/api/comparisons/:id/calibration", (c) => {
    const r = comparisons.calibration(Number(c.req.param("id")), {
      profileId: Number(c.req.query("profileId")),
      version: Number(c.req.query("version")),
    });
    return r ? c.json(r) : c.json({ error: "Profil absent de cette Comparaison." }, 404);
  });
  // « Appliquer » les seuils calibrés : nouvelle Version du Profil (la Version courante, seuils remplacés).
  app.post("/api/profiles/:id/thresholds", async (c) => {
    const id = Number(c.req.param("id"));
    const body = (await c.req.json().catch(() => null)) as { thresholds?: Record<string, unknown> } | null;
    const thresholds = body?.thresholds ?? {};
    const p = profiles.get(id);
    if (!p) return c.json({ error: "Profil introuvable." }, 404);
    const ids = new Set(p.version.content.categories.map((x) => x.id));
    for (const [cat, t] of Object.entries(thresholds)) {
      if (!ids.has(cat)) return c.json({ error: `Catégorie inconnue : ${cat}.` }, 400);
      if (typeof t !== "number" || t < 0 || t > 1)
        return c.json({ error: "Un seuil est un nombre entre 0 et 1." }, 400);
    }
    const content = {
      ...p.version.content,
      categories: p.version.content.categories.map((x) =>
        x.id in thresholds ? { ...x, threshold: thresholds[x.id] as number } : x,
      ),
    };
    const r = await profiles.update(id, p.name, content);
    return r.ok
      ? c.json(r.profile)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  app.post("/api/comparisons/:id/cancel", (c) => {
    const r = comparisons.cancel(Number(c.req.param("id")));
    return r ? c.json(r) : c.json({ error: "Comparaison introuvable." }, 404);
  });
  const onboarding = new Onboarding(db, settings, Boolean(desktop));
  app.get("/api/onboarding", (c) => c.json(onboarding.view()));
  app.post("/api/onboarding/dismiss", (c) => c.json(onboarding.dismiss()));
  app.post("/api/onboarding/restart", (c) => c.json(onboarding.restart()));
  for (const action of ["skip", "resume"] as const) {
    app.post(`/api/onboarding/${action}`, async (c) => {
      const step = ((await c.req.json().catch(() => ({}))) as { step?: unknown }).step;
      if (!isStep(step)) return c.json({ error: "Étape inconnue." }, 400);
      return c.json(onboarding[action](step));
    });
  }
  app.get("/api/profile-templates", (c) =>
    c.json(
      PROFILE_TEMPLATES.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        categories: t.categories.map((cat) => categoryPath(t.categories, cat.id)),
      })),
    ),
  );
  const fromTemplate = z.object({
    templateId: z.string(),
    name: z.string().trim().min(1).max(100),
    providerId: z.number().int(),
    model: z.string().min(1),
  });
  const transfer = new ProfileTransfer(profiles, providers, now);
  app.get("/api/profiles/:id/export", (c) => {
    const v = c.req.query("version");
    const r = transfer.export(
      Number(c.req.param("id")),
      v === undefined ? undefined : Number(v),
      c.req.query("includeExamples") === "1",
    );
    if (!r.ok) return c.json("error" in r ? { error: r.error } : { errors: r.errors }, r.status);
    return c.body(r.yaml, 200, {
      "content-type": "application/yaml; charset=utf-8",
      "content-disposition": `attachment; filename="${r.filename}"`,
    });
  });
  const importText = z.object({ text: z.string().min(1).max(2_000_000) });
  app.post("/api/profiles/import/preview", async (c) => {
    const parsed = importText.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Contenu du fichier requis." }, 400);
    const r = transfer.preview(parsed.data.text);
    return r.ok
      ? c.json(r.preview)
      : c.json("error" in r ? { error: r.error } : { errors: r.errors }, r.status);
  });
  const importBody = importText.extend({
    providerId: z.number().int(),
    fallbackProviderId: z.number().int().nullable().optional(),
    mode: z.enum(["new", "new-version"]),
    targetProfileId: z.number().int().optional(),
  });
  app.post("/api/profiles/import", async (c) => {
    const parsed = importBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Import invalide", issues: parsed.error.issues }, 400);
    const r = await transfer.import(parsed.data);
    if (!r.ok) return c.json("error" in r ? { error: r.error } : { errors: r.errors }, r.status);
    return c.json(r.profile, r.created ? 201 : 200);
  });
  app.post("/api/profiles/from-template", async (c) => {
    const parsed = fromTemplate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Nom, modèle de Profil et modèle de décision requis." }, 400);
    const { templateId, name, providerId, model } = parsed.data;
    if (!PROFILE_TEMPLATES.some((t) => t.id === templateId))
      return c.json({ error: "Modèle de Profil inconnu." }, 400);
    // Même chemin que la création manuelle : le modèle doit être un modèle de décision choisissable.
    const r = await profiles.create(name, profileFromTemplate(templateId, { providerId, model }));
    return r.ok
      ? c.json(r.profile, 201)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  app.post("/api/profiles", async (c) => {
    const parsed = profileBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "Profil invalide", errors: ["Nom et contenu requis."] }, 400);
    const r = await profiles.create(parsed.data.name, parsed.data.content);
    return r.ok
      ? c.json(r.profile, 201)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  const emailSample = z.union([
    z.object({ eml: z.string().min(1) }),
    z.object({
      from: z.object({ name: z.string().optional(), address: z.string() }),
      subject: z.string().default(""),
      date: z.string().default(() => new Date().toISOString()),
      text: z.string().default(""),
      to: z.array(z.object({ name: z.string().optional(), address: z.string() })).default([]),
    }),
  ]);
  const toEmail = async (sample: z.infer<typeof emailSample>): Promise<EmailMessage> =>
    "eml" in sample ? parseEml(sample.eml) : { ...sample, cc: [], attachments: [], headers: {} };
  const sampleBody = z.object({ content: z.unknown(), email: emailSample });

  app.post("/api/profiles/preview", async (c) => {
    const body = sampleBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ errors: ["Contenu et email d'exemple requis."] }, 400);
    const parsed = parseProfileContent(body.data.content);
    if (!parsed.ok) return c.json({ errors: parsed.errors }, 400);
    const email = await toEmail(body.data.email);
    const req = buildDecisionRequest(parsed.content, prepareEmailInput(email, parsed.content.input));
    return c.json({ system: req.system, user: req.user, schema: req.schema });
  });
  app.post("/api/profiles/try", async (c) => {
    const body = sampleBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ errors: ["Contenu et email d'exemple requis."] }, 400);
    const checked = await profiles.check(body.data.content);
    if (!checked.ok)
      return c.json(
        "errors" in checked ? { errors: checked.errors } : { error: checked.error },
        checked.status,
      );
    const content = checked.content;
    const email = await toEmail(body.data.email);
    const r = await decideEmail({ profile: content, email, clientFor: (id) => providers.clientFor(id) });
    if (!r.ok) return c.json(r);
    return c.json({
      ...r,
      retained: r.retained.map((id) => ({ id, path: categoryPath(content.categories, id) })),
      action: computeAction(content, r.retained, email, null),
    });
  });
  app.get("/api/profiles", (c) => c.json(profiles.list()));
  app.get("/api/profiles/:id", (c) => {
    const p = profiles.get(Number(c.req.param("id")));
    return p ? c.json(p) : c.json({ error: "Profil introuvable." }, 404);
  });
  app.put("/api/profiles/:id", async (c) => {
    const parsed = profileBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ errors: ["Nom et contenu requis."] }, 400);
    const r = await profiles.update(Number(c.req.param("id")), parsed.data.name, parsed.data.content);
    return r.ok
      ? c.json(r.profile)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });
  app.get("/api/profiles/:id/versions", (c) => c.json(profiles.versions(Number(c.req.param("id")))));
  app.post("/api/profiles/:id/versions/:number/restore", (c) => {
    const r = profiles.restore(Number(c.req.param("id")), Number(c.req.param("number")));
    return r.ok
      ? c.json(r.profile)
      : c.json("errors" in r ? { errors: r.errors } : { error: r.error }, r.status);
  });

  let backgroundRunning = false;
  const background = async () => {
    // Un tick ne chevauche jamais le précédent (un webhook lent ne doit pas empiler les envois).
    if (backgroundRunning) return;
    backgroundRunning = true;
    try {
      const { purgedDecisions } = runMaintenance(db, now);
      if (purgedDecisions) logger.info("Journal purgé", { purgedDecisions });
      await alerts.notify();
      await alerts.dailySummary();
      await updates.check();
    } catch (e) {
      logger.error("Tâche de fond en échec", { reason: (e as Error).message });
    } finally {
      backgroundRunning = false;
    }
  };
  return { app, scheduler, background };
}
