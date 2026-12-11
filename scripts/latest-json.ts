// Manifeste de l'updater Tauri (latest.json) à partir des fichiers d'une Release et de leurs signatures.
// Usage : bun scripts/latest-json.ts <dossier des fichiers> <version> <propriétaire/nom> <tag> > latest.json

/** Correspondance nom de fichier → plateforme de l'updater Tauri. */
const PLATFORMS: [RegExp, string][] = [
  [/_aarch64\.app\.tar\.gz$/, "darwin-aarch64"],
  [/_x64\.app\.tar\.gz$/, "darwin-x86_64"],
  [/_x64-setup\.exe$/, "windows-x86_64"],
  [/_arm64-setup\.exe$/, "windows-aarch64"],
  [/_amd64\.AppImage$/, "linux-x86_64"],
  [/_aarch64\.AppImage$/, "linux-aarch64"],
];

export type LatestJson = {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
};

/** Seuls les fichiers accompagnés de leur signature (`.sig`) sont proposés : jamais de mise à jour non signée. */
export function buildLatestJson(
  files: Map<string, string | null>,
  o: { version: string; repository: string; tag: string; pubDate: string },
): LatestJson {
  const platforms: LatestJson["platforms"] = {};
  for (const [name, signature] of files) {
    const platform = PLATFORMS.find(([re]) => re.test(name))?.[1];
    if (!platform || !signature) continue;
    platforms[platform] = {
      signature: signature.trim(),
      url: `https://github.com/${o.repository}/releases/download/${o.tag}/${encodeURIComponent(name)}`,
    };
  }
  return {
    version: o.version,
    notes: `Notes de version : https://github.com/${o.repository}/releases/tag/${o.tag}`,
    pub_date: o.pubDate,
    platforms,
  };
}

if (import.meta.main) {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const [dir, version, repository, tag] = process.argv.slice(2);
  if (!dir || !version || !repository || !tag) {
    console.error("usage : bun scripts/latest-json.ts <dossier> <version> <propriétaire/nom> <tag>");
    process.exit(2);
  }
  const names = readdirSync(dir);
  const files = new Map(
    names
      .filter((n) => !n.endsWith(".sig"))
      .map(
        (n) => [n, names.includes(`${n}.sig`) ? readFileSync(join(dir, `${n}.sig`), "utf8") : null] as const,
      ),
  );
  const latest = buildLatestJson(files, { version, repository, tag, pubDate: new Date().toISOString() });
  if (Object.keys(latest.platforms).length === 0) {
    console.error("Aucun paquet signé : latest.json non produit.");
    process.exit(1);
  }
  console.log(JSON.stringify(latest, null, 2));
}
