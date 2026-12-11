// Schéma Drizzle : source des migrations SQL (bun run db:generate).
import { sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Réglages de l'application faits dans l'UI (clé / valeur JSON). */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});
