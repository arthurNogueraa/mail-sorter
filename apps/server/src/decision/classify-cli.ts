// Outil de dev : `mail-sorter classify --profile <id> --eml <fichier>`.
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { categoryPath, computeAction } from "@mail-sorter/core";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import { decideEmail } from "./decision-engine";
import { parseEml } from "./parse-eml";

export async function runClassifyCli(
  deps: { db: Database; profiles: ProfileService; providers: ProviderService },
  profileId: number,
  emlPath: string,
): Promise<number> {
  const profile = deps.profiles.get(profileId);
  if (!profile) {
    console.error(`Profil ${profileId} introuvable.`);
    return 1;
  }
  const content = profile.version.content;
  const email = await parseEml(readFileSync(emlPath));
  const r = await decideEmail({ profile: content, email, clientFor: (id) => deps.providers.clientFor(id) });
  console.log(`Profil « ${profile.name} », Version ${profile.version.number} · email « ${email.subject} »`);
  if (!r.ok) {
    console.error(`Échec : ${r.error}`);
    return 1;
  }
  const path = (id: string) => categoryPath(content.categories, id);
  console.log(`Modèle : ${r.modelUsed} (${r.latencyMs} ms)`);
  console.log(
    `Retenues : ${r.retained.length ? r.retained.map(path).join(", ") : "aucune (l'email resterait en place)"}`,
  );
  console.log(`Justification : ${r.justification}`);
  const action = computeAction(content, r.retained, email, null);
  console.log(
    action.kind === "move"
      ? `Action : déplacer vers ${action.folder.join("/")}`
      : `Action : rester en place (${action.reason === "category" ? "Catégorie « rester en place »" : "aucune Catégorie retenue"})`,
  );
  console.log("Scores :");
  for (const c of content.categories)
    console.log(`  ${path(c.id).padEnd(32)} ${(r.scores[c.id] ?? 0).toFixed(2)}`);
  return 0;
}
