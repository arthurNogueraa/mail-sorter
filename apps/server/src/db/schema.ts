// Schéma Drizzle : source des migrations SQL (bun run db:generate).
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

/** Réglages de l'application faits dans l'UI (clé / valeur JSON). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Secrets chiffrés (AES-256-GCM) : mots de passe IMAP, clés de Fournisseurs. Jamais de texte en clair. */
export const secrets = sqliteTable("secrets", {
  ref: text("ref").primaryKey(),
  kind: text("kind", { enum: ["password", "api-key", "webhook"] }).notNull(),
  iv: text("iv").notNull(),
  ciphertext: text("ciphertext").notNull(),
  tag: text("tag").notNull(),
  hint: text("hint").notNull(),
  needsReentry: integer("needs_reentry", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

/** Fournisseurs LLM. La clé est dans `secrets` (ref `provider:<id>:api-key`), jamais ici. */
export const providers = sqliteTable("providers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["openrouter-decisions", "openai-compatible", "anthropic"] }).notNull(),
  baseUrl: text("base_url"),
  createdAt: text("created_at").notNull(),
  /** Limites de débit (null = valeurs par défaut selon l'adresse). */
  /** Budget mensuel en dollars (null = pas de budget). */
  monthlyBudget: real("monthly_budget"),
  ratePerMinute: integer("rate_per_minute"),
  rateConcurrency: integer("rate_concurrency"),
});

/** Modèles « à tester » qui ont réussi le test de sortie structurée : ils deviennent choisissables. */
export const validatedModels = sqliteTable(
  "validated_models",
  {
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull(),
    validatedAt: text("validated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.providerId, t.modelId] })],
);

/** Boîtes IMAP. Le mot de passe est dans `secrets` (ref `mailbox:<id>:password`), jamais ici. */
export const mailboxes = sqliteTable("mailboxes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull(),
  security: text("security", { enum: ["tls", "starttls"] }).notNull(),
  username: text("username").notNull(),
  pinnedFingerprint: text("pinned_fingerprint"),
  /** Liste JSON des Dossiers surveillés. */
  watchedFolders: text("watched_folders").notNull().default('["INBOX"]'),
  rootFolder: text("root_folder"),
  createdAt: text("created_at").notNull(),
  /** Profil de décision actif (sa Version courante s'applique aux nouveaux emails). */
  profileId: integer("profile_id").references((): AnySQLiteColumn => profiles.id, { onDelete: "set null" }),
  /** Activée : un point de départ est fixé, les Passages peuvent tourner. */
  active: integer("active", { mode: "boolean" }).notNull().default(false),
  /**
   * Obsolète depuis `mode`, tenu à jour (vrai sauf en mode automatique) pour qu'une base ramenée à une
   * version précédente ne déplace rien sans accord.
   */
  simulation: integer("simulation", { mode: "boolean" }).notNull().default(true),
  /**
   * Mode de tri : « simulation » (rien ne bouge), « review » (Avec validation : les déplacements attendent
   * l'accord de l'utilisateur), « auto » (Automatique : les déplacements se font sans validation).
   */
  mode: text("mode", { enum: ["simulation", "review", "auto"] })
    .notNull()
    .default("simulation"),
  /** Nombre maximal d'emails traités par Passage. */
  passageLimit: integer("passage_limit").notNull().default(50),
  /** Planification (expression cron), évaluée dans le fuseau de l'application. */
  schedule: text("schedule").notNull().default("*/15 * * * *"),
  /** Dernier créneau pris en compte (ISO) : sert à détecter les créneaux dus ou manqués. */
  lastSlotAt: text("last_slot_at"),
  /** Pause automatique (identifiants refusés, surcharge répétée…) ; null = active. */
  pausedReason: text("paused_reason"),
  /** Échecs passagers consécutifs (surcharge, réseau) et attente en cours avant le prochain Passage. */
  transientFailures: integer("transient_failures").notNull().default(0),
  backoffUntil: text("backoff_until"),
});

/** File d'exécution persistée : une tâche = un Passage (planifié, de reprise ou manuel). */
export const jobs = sqliteTable("jobs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mailboxId: integer("mailbox_id")
    .notNull()
    .references(() => mailboxes.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["scheduled", "reprise", "manual", "backfill"] }).notNull(),
  status: text("status", {
    enum: ["queued", "running", "done", "failed", "skipped", "interrupted"],
  }).notNull(),
  createdAt: text("created_at").notNull(),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
  error: text("error"),
});

/** Point de départ de chaque Dossier surveillé : prochain UID à examiner, pour une UIDVALIDITY donnée. */
export const folderCursors = sqliteTable(
  "folder_cursors",
  {
    mailboxId: integer("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    folder: text("folder").notNull(),
    uidValidity: text("uid_validity").notNull(),
    nextUid: integer("next_uid").notNull(),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.folder] })],
);

/** Registre « déjà traité » : un email (clé Message-ID ou empreinte) n'est jamais retraité. */
export const processedEmails = sqliteTable(
  "processed_emails",
  {
    mailboxId: integer("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    emailKey: text("email_key").notNull(),
    folder: text("folder").notNull(),
    uid: integer("uid").notNull(),
    uidValidity: text("uid_validity").notNull(),
    status: text("status", { enum: ["decided", "failed", "abandoned"] }).notNull(),
    createdAt: text("created_at").notNull(),
    /** Essais de décision (1 = premier Passage) ; abandon après 4 (premier + 3 réessais). */
    attempts: integer("attempts").notNull().default(1),
    lastError: text("last_error"),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.emailKey] })],
);

/** Journal des décisions. */
export const decisions = sqliteTable("decisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mailboxId: integer("mailbox_id")
    .notNull()
    .references(() => mailboxes.id, { onDelete: "cascade" }),
  folder: text("folder").notNull(),
  uid: integer("uid").notNull(),
  emailKey: text("email_key").notNull(),
  subject: text("subject").notNull(),
  fromText: text("from_text").notNull(),
  receivedAt: text("received_at").notNull(),
  profileId: integer("profile_id").notNull(),
  profileVersion: integer("profile_version").notNull(),
  status: text("status", {
    enum: ["simulated", "proposed", "applied", "kept", "moved_by_user", "failed", "undone", "rejected"],
  }).notNull(),
  retained: text("retained").notNull().default("[]"),
  scores: text("scores").notNull().default("{}"),
  justification: text("justification").notNull().default(""),
  action: text("action"),
  model: text("model"),
  error: text("error"),
  durationMs: integer("duration_ms").notNull(),
  createdAt: text("created_at").notNull(),
  /** Chemin IMAP du dossier de destination, une fois l'Action appliquée. */
  destination: text("destination"),
  appliedAt: text("applied_at"),
  /** UID de l'email dans le dossier de destination (COPYUID), pour l'Annulation. */
  destinationUid: integer("destination_uid"),
  destinationUidValidity: text("destination_uid_validity"),
  /** Après Annulation : UID de l'email revenu dans son dossier d'origine (pour l'ajouter à un Jeu de données). */
  undoUid: integer("undo_uid"),
  undoUidValidity: text("undo_uid_validity"),
  undoneAt: text("undone_at"),
  /** Message envoyé au modèle, tel quel (déjà masqué si l'option est active) ; purgé avec le journal. */
  prompt: text("prompt"),
  /** « Ranger ailleurs » : date de la correction par l'utilisateur. */
  correctedAt: text("corrected_at"),
  /** État avant la correction (JSON : statut, Catégories, Action, destination), pour l'annuler. */
  correctionPrevious: text("correction_previous"),
});

/** Événements d'une Boîte (ex. UIDVALIDITY changée). */
export const mailboxEvents = sqliteTable("mailbox_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mailboxId: integer("mailbox_id")
    .notNull()
    .references(() => mailboxes.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  detail: text("detail").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Compte administrateur unique (Docker). Le secret TOTP est dans `secrets` (ref `admin:totp`). */
export const admin = sqliteTable("admin", {
  id: integer("id").primaryKey(),
  passwordHash: text("password_hash").notNull(),
  totpEnabled: integer("totp_enabled", { mode: "boolean" }).notNull().default(false),
  createdAt: text("created_at").notNull(),
});

/** Sessions de l'UI : seul le hachage du jeton est stocké. */
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

/** Profils de décision. Leur contenu vit dans des Versions immuables. */
export const profiles = sqliteTable("profiles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  createdAt: text("created_at").notNull(),
});

/** Versions immuables d'un Profil : jamais modifiées, seulement ajoutées. */
export const profileVersions = sqliteTable(
  "profile_versions",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    /** Contenu JSON (ProfileContent). */
    content: text("content").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.number] })],
);

/** Rattrapage de l'historique : liste figée des emails à traiter et progression (reprise après arrêt). */
export const backfills = sqliteTable("backfills", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  mailboxId: integer("mailbox_id")
    .notNull()
    .references(() => mailboxes.id, { onDelete: "cascade" }),
  /** Début de la période (AAAA-MM-JJ) ; la fin est l'activation de la Boîte. */
  since: text("since").notNull(),
  status: text("status", { enum: ["running", "paused", "cancelled", "done"] }).notNull(),
  batchSize: integer("batch_size").notNull().default(50),
  pauseSeconds: integer("pause_seconds").notNull().default(30),
  /** JSON : [{ folder, uidValidity, uid }], du plus récent au plus ancien. */
  items: text("items").notNull(),
  total: integer("total").notNull(),
  position: integer("position").notNull().default(0),
  decided: integer("decided").notNull().default(0),
  failed: integer("failed").notNull().default(0),
  createdAt: text("created_at").notNull(),
  nextBatchAt: text("next_batch_at"),
  finishedAt: text("finished_at"),
});

/** Prix d'un modèle (dollars par million de jetons), modifiable dans l'application. */
export const modelPrices = sqliteTable(
  "model_prices",
  {
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    inputPerMillion: real("input_per_million").notNull(),
    outputPerMillion: real("output_per_million").notNull(),
  },
  (t) => [primaryKey({ columns: [t.providerId, t.model] })],
);

/** Un appel de décision au modèle et son coût (null = inconnu, faute de prix). */
export const modelCalls = sqliteTable(
  "model_calls",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    providerId: integer("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    mailboxId: integer("mailbox_id").references(() => mailboxes.id, { onDelete: "set null" }),
    profileId: integer("profile_id").references(() => profiles.id, { onDelete: "set null" }),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    cost: real("cost"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("model_calls_created_at").on(t.createdAt)],
);

/** Dernier envoi de chaque alerte par webhook : au plus un envoi par heure et par problème. */
export const alertNotifications = sqliteTable("alert_notifications", {
  key: text("key").primaryKey(),
  lastSentAt: text("last_sent_at").notNull(),
});

/** Jeu de données du Banc d'essai : des emails étiquetés selon l'arbre de Catégories d'un Profil de référence. */
export const datasets = sqliteTable("datasets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  profileId: integer("profile_id").references(() => profiles.id, { onDelete: "set null" }),
  createdAt: text("created_at").notNull(),
});

export const datasetEmails = sqliteTable(
  "dataset_emails",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    datasetId: integer("dataset_id")
      .notNull()
      .references(() => datasets.id, { onDelete: "cascade" }),
    emailKey: text("email_key").notNull(),
    /** EmailMessage (JSON) : tout ce qu'il faut pour rejouer une décision sans le serveur IMAP. */
    email: text("email").notNull(),
    source: text("source", { enum: ["mailbox", "search", "journal", "file"] }).notNull(),
    /** Étiquettes validées (JSON, identifiants de Catégories) ; null = pas encore étiqueté. */
    labels: text("labels"),
    /** Pré-étiquetage (JSON { labels, profileId, version }) : distinct des étiquettes tant qu'il n'est pas validé. */
    suggestion: text("suggestion"),
    labeledAt: text("labeled_at"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("dataset_emails_key").on(t.datasetId, t.emailKey)],
);

/** Comparaison de Versions de Profil sur un Jeu de données. Les métriques sont recalculées à la lecture. */
export const comparisons = sqliteTable("comparisons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  datasetId: integer("dataset_id")
    .notNull()
    .references(() => datasets.id, { onDelete: "cascade" }),
  /** JSON : [{ profileId, version }]. */
  profiles: text("profiles").notNull(),
  passes: integer("passes").notNull().default(1),
  status: text("status", { enum: ["running", "done", "failed", "cancelled", "interrupted"] }).notNull(),
  progressDone: integer("progress_done").notNull().default(0),
  progressTotal: integer("progress_total").notNull().default(0),
  error: text("error"),
  createdAt: text("created_at").notNull(),
  finishedAt: text("finished_at"),
});

/** Réponses mises en cache par (Version de Profil, email, passe) : relancer une Comparaison ne rappelle pas le modèle. */
export const comparisonAnswers = sqliteTable(
  "comparison_answers",
  {
    profileId: integer("profile_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    datasetEmailId: integer("dataset_email_id")
      .notNull()
      .references(() => datasetEmails.id, { onDelete: "cascade" }),
    pass: integer("pass").notNull(),
    ok: integer("ok", { mode: "boolean" }).notNull(),
    /** JSON : identifiants des Catégories retenues. */
    retained: text("retained").notNull(),
    /** JSON : scores par Catégorie (seuils calibrés). */
    scores: text("scores").notNull().default("{}"),
    error: text("error"),
    cost: real("cost"),
    latencyMs: integer("latency_ms").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.profileId, t.version, t.datasetEmailId, t.pass] })],
);

/** Jetons d'accès au serveur MCP (Claude ou un autre client) : seule l'empreinte SHA-256 est gardée. */
export const mcpTokens = sqliteTable("mcp_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: text("created_at").notNull(),
  lastUsedAt: text("last_used_at"),
  revokedAt: text("revoked_at"),
});

/** Journal des actions faites par le serveur MCP (outil appelé, succès, résumé). */
export const mcpEvents = sqliteTable("mcp_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenId: integer("token_id").references(() => mcpTokens.id, { onDelete: "set null" }),
  tool: text("tool").notNull(),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  detail: text("detail"),
  createdAt: text("created_at").notNull(),
});
