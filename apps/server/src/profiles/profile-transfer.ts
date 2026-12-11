import {
  categoryPath,
  type ProfileExport,
  profileContentFromExport,
  readProfileExport,
  toProfileExport,
} from "@mail-sorter/core";
import type { ProviderService } from "../providers/provider-service";
import type { ProfileService, ProfileView, SaveResult } from "./profile-service";

type Fail =
  | { ok: false; status: 400 | 404 | 409 | 422; error: string }
  | { ok: false; status: 400; errors: string[] };
export type ImportPreview = {
  name: string;
  sourceVersion: number;
  provider: ProfileExport["provider"];
  model: string;
  fallback: ProfileExport["fallback"];
  categories: string[];
  pinnedExamples: number;
  /** Profil local de même nom : l'admin choisit « nouvelle Version » ou « nouveau Profil ». */
  conflict: { id: number; name: string } | null;
  providers: { id: number; name: string; type: string; match: "name" | "type" | null }[];
  suggestedProviderId: number | null;
  suggestedFallbackProviderId: number | null;
};
export type ImportRequest = {
  text: string;
  providerId: number;
  fallbackProviderId?: number | null;
  mode: "new" | "new-version";
  targetProfileId?: number;
};

/** Décode un fichier YAML ou JSON (le JSON est un sous-ensemble du YAML). */
function decode(text: string): { ok: true; doc: ProfileExport } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = Bun.YAML.parse(text);
  } catch (e) {
    return { ok: false, error: `Fichier illisible (YAML ou JSON attendu) : ${(e as Error).message}` };
  }
  return readProfileExport(raw);
}

/** Export et import des Profils (une Version, en YAML) entre installations. */
export class ProfileTransfer {
  constructor(
    private readonly profiles: ProfileService,
    private readonly providers: ProviderService,
    private readonly now: () => number = Date.now,
  ) {}

  /** YAML d'une Version (la courante par défaut). Les exemples épinglés ne sont inclus que sur demande. */
  export(
    profileId: number,
    versionNumber?: number,
    includeExamples = false,
  ): { ok: true; yaml: string; filename: string } | Fail {
    const profile = this.profiles.get(profileId);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const version =
      versionNumber === undefined
        ? profile.version
        : this.profiles.versions(profileId).find((v) => v.number === versionNumber);
    if (!version) return { ok: false, status: 404, error: "Version introuvable." };
    const doc = toProfileExport(version.content, {
      name: profile.name,
      versionNumber: version.number,
      exportedAt: new Date(this.now()).toISOString(),
      providerOf: (id) => {
        const p = this.providers.get(id);
        return { name: p?.name ?? `Fournisseur ${id}`, type: p?.kind ?? "openai-compatible" };
      },
      // Les exemples épinglés arrivent avec les Jeux de données ; aucun pour l'instant.
      examples: [],
      includeExamples,
    });
    const slug =
      profile.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "profil";
    const header = [
      "# Profil de décision mail-sorter : aucun secret, le Fournisseur est désigné par son nom et son type.",
      `# Schéma : docs/schemas/profile-export.v${doc.formatVersion}.schema.json`,
      "",
    ].join("\n");
    return {
      ok: true,
      yaml: header + Bun.YAML.stringify(doc, null, 2),
      filename: `${slug}-v${version.number}.mail-sorter.yaml`,
    };
  }

  private suggest(ref: ProfileExport["provider"]) {
    const local = this.providers.list();
    const rows = local.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.kind as string,
      match: p.name === ref.name ? ("name" as const) : p.kind === ref.type ? ("type" as const) : null,
    }));
    const best = rows.find((r) => r.match === "name") ?? rows.find((r) => r.match === "type") ?? null;
    return { rows, best: best?.id ?? null };
  }

  private conflictFor(name: string): { id: number; name: string } | null {
    const p = this.profiles.list().find((x) => x.name === name);
    return p ? { id: p.id, name: p.name } : null;
  }

  preview(text: string): { ok: true; preview: ImportPreview } | Fail {
    const decoded = decode(text);
    if (!decoded.ok) return { ok: false, status: 400, error: decoded.error };
    const doc = decoded.doc;
    const main = this.suggest(doc.provider);
    return {
      ok: true,
      preview: {
        name: doc.name,
        sourceVersion: doc.sourceVersion,
        provider: doc.provider,
        model: doc.model,
        fallback: doc.fallback,
        categories: doc.categories.map((c) => categoryPath(doc.categories, c.id)),
        pinnedExamples: doc.pinnedExamples.count,
        conflict: this.conflictFor(doc.name),
        providers: main.rows,
        suggestedProviderId: main.best,
        suggestedFallbackProviderId: doc.fallback ? this.suggest(doc.fallback.provider).best : null,
      },
    };
  }

  /**
   * Import : le contenu passe par les mêmes contrôles qu'une saisie (dont le modèle choisissable chez le
   * Fournisseur associé). Rien n'est jamais écrasé : nouvelle Version ou nouveau Profil.
   */
  async import(req: ImportRequest): Promise<{ ok: true; profile: ProfileView; created: boolean } | Fail> {
    const decoded = decode(req.text);
    if (!decoded.ok) return { ok: false, status: 400, error: decoded.error };
    const doc = decoded.doc;
    if (!this.providers.get(req.providerId))
      return { ok: false, status: 400, error: "Fournisseur local à associer introuvable." };
    if (doc.fallback && req.fallbackProviderId && !this.providers.get(req.fallbackProviderId)) {
      return { ok: false, status: 400, error: "Fournisseur du modèle de repli introuvable." };
    }
    const content = profileContentFromExport(doc, {
      providerId: req.providerId,
      fallbackProviderId: req.fallbackProviderId ?? null,
    });
    let r: SaveResult;
    if (req.mode === "new-version") {
      const target = req.targetProfileId ? this.profiles.get(req.targetProfileId) : null;
      if (!target) return { ok: false, status: 404, error: "Profil à compléter introuvable." };
      r = await this.profiles.update(target.id, target.name, content);
    } else {
      const name = this.conflictFor(doc.name) ? this.freeName(`${doc.name} (importé)`) : doc.name;
      r = await this.profiles.create(name, content);
    }
    if (!r.ok) return r.status === 404 ? { ok: false, status: 404, error: r.error } : r;
    return { ok: true, profile: r.profile, created: req.mode === "new" };
  }

  private freeName(base: string): string {
    let name = base;
    for (let i = 2; this.conflictFor(name); i++) name = `${base} ${i}`;
    return name;
  }
}
