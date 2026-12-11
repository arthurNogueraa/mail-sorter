// Fichier généré par `bun run db:generate` : ne pas modifier à la main.
import type { Migration } from "../database";
import m0 from "./0000_init_settings.sql" with { type: "text" };
import m1 from "./0001_secrets.sql" with { type: "text" };
import m2 from "./0002_providers.sql" with { type: "text" };

export const migrations: Migration[] = [
  { id: "0000_init_settings", sql: m0 },
  { id: "0001_secrets", sql: m1 },
  { id: "0002_providers", sql: m2 },
];
