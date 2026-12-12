// Fichier généré par `bun run db:generate` : ne pas modifier à la main.
import type { Migration } from "../database";
import m0 from "./0000_init_settings.sql" with { type: "text" };
import m1 from "./0001_secrets.sql" with { type: "text" };
import m2 from "./0002_providers.sql" with { type: "text" };
import m3 from "./0003_mailboxes.sql" with { type: "text" };
import m4 from "./0004_auth.sql" with { type: "text" };
import m5 from "./0005_profiles.sql" with { type: "text" };
import m6 from "./0006_mailbox_profile.sql" with { type: "text" };
import m7 from "./0007_passages.sql" with { type: "text" };
import m8 from "./0008_scheduling.sql" with { type: "text" };
import m9 from "./0009_actions.sql" with { type: "text" };
import m10 from "./0010_journal.sql" with { type: "text" };
import m11 from "./0011_resilience.sql" with { type: "text" };
import m12 from "./0012_backfills.sql" with { type: "text" };
import m13 from "./0013_costs.sql" with { type: "text" };
import m14 from "./0014_alerts.sql" with { type: "text" };
import m15 from "./0015_datasets.sql" with { type: "text" };
import m16 from "./0016_comparisons.sql" with { type: "text" };
import m17 from "./0017_corrections.sql" with { type: "text" };
import m18 from "./0018_sort_modes.sql" with { type: "text" };
import m19 from "./0019_mcp.sql" with { type: "text" };

export const migrations: Migration[] = [
  { id: "0000_init_settings", sql: m0 },
  { id: "0001_secrets", sql: m1 },
  { id: "0002_providers", sql: m2 },
  { id: "0003_mailboxes", sql: m3 },
  { id: "0004_auth", sql: m4 },
  { id: "0005_profiles", sql: m5 },
  { id: "0006_mailbox_profile", sql: m6 },
  { id: "0007_passages", sql: m7 },
  { id: "0008_scheduling", sql: m8 },
  { id: "0009_actions", sql: m9 },
  { id: "0010_journal", sql: m10 },
  { id: "0011_resilience", sql: m11 },
  { id: "0012_backfills", sql: m12 },
  { id: "0013_costs", sql: m13 },
  { id: "0014_alerts", sql: m14 },
  { id: "0015_datasets", sql: m15 },
  { id: "0016_comparisons", sql: m16 },
  { id: "0017_corrections", sql: m17 },
  { id: "0018_sort_modes", sql: m18 },
  { id: "0019_mcp", sql: m19 },
];
