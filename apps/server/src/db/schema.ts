// Schéma Drizzle : source des migrations SQL (bun run db:generate).
import { type AnySQLiteColumn, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Réglages de l'application faits dans l'UI (clé / valeur JSON). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

/** Secrets chiffrés (AES-256-GCM) : mots de passe IMAP, clés de Fournisseurs. Jamais de texte en clair. */
export const secrets = sqliteTable("secrets", {
  ref: text("ref").primaryKey(),
  kind: text("kind", { enum: ["password", "api-key"] }).notNull(),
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
  kind: text("kind", { enum: ["openai-compatible", "anthropic"] }).notNull(),
  baseUrl: text("base_url"),
  createdAt: text("created_at").notNull(),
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
