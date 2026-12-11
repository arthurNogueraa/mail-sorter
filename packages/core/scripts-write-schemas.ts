// Régénère les JSON Schema publiés dans docs/schemas (bun run packages/core/scripts-write-schemas.ts).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PROFILE_FORMAT_VERSION, profileExportJsonSchema } from "./src/profile-export";

const target = join(
  import.meta.dir,
  `../../docs/schemas/profile-export.v${PROFILE_FORMAT_VERSION}.schema.json`,
);
writeFileSync(target, `${JSON.stringify(profileExportJsonSchema(), null, 2)}\n`);
console.log(`Schéma écrit : ${target}`);
