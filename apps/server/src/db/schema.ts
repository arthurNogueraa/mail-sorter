// Schéma Drizzle : source des migrations SQL (bun run db:generate).
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
