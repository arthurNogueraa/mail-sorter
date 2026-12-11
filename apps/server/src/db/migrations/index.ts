// Fichier généré par `bun run db:generate` : ne pas modifier à la main.
import type { Migration } from "../database";
import m0 from "./0000_init_settings.sql" with { type: "text" };

export const migrations: Migration[] = [{ id: "0000_init_settings", sql: m0 }];
