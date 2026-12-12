// Aperçu du tri (assistant de premier lancement) : classe les derniers emails du premier Dossier surveillé
// avec un Profil, **sans rien déplacer ni rien inscrire dans l'Activité**. Seuls les appels au modèle ont lieu
// (et sont comptés dans les coûts) : l'utilisateur juge le tri sur ses vrais emails avant d'activer.
import type { Database } from "bun:sqlite";
import { type Action, categoryPath, computeAction } from "@mail-sorter/core";
import { decideEmail } from "../decision/decision-engine";
import { parseEml } from "../decision/parse-eml";
import type { ProfileService } from "../profiles/profile-service";
import type { ProviderService } from "../providers/provider-service";
import { NO_CONTROL, type TaskControl } from "../tasks/task-service";
import type { PassageService } from "./passage-service";

/** Au plus autant d'emails par aperçu : un aperçu coûte un appel au modèle par email. */
export const MAX_PREVIEW = 20;

export type PreviewItem = {
  subject: string;
  from: string;
  date: string;
  categories: string[];
  action: Action | null;
  justification: string;
  error: string | null;
};

export class PreviewService {
  constructor(
    private readonly db: Database,
    private readonly passages: PassageService,
    private readonly profiles: ProfileService,
    private readonly providers: ProviderService,
  ) {}

  async preview(
    mailboxId: number,
    profileId: number,
    limit: number,
    control: TaskControl = NO_CONTROL,
  ): Promise<
    { ok: true; folder: string; items: PreviewItem[] } | { ok: false; status: 404 | 502; error: string }
  > {
    const profile = this.profiles.get(profileId);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const m = this.db
      .query<{ watched_folders: string; root_folder: string | null }, [number]>(
        "SELECT watched_folders, root_folder FROM mailboxes WHERE id = ?",
      )
      .get(mailboxId);
    if (!m) return { ok: false, status: 404, error: "Boîte introuvable." };
    const folder = (JSON.parse(m.watched_folders) as string[])[0] ?? "INBOX";
    const content = profile.version.content;
    const n = Math.max(1, Math.min(MAX_PREVIEW, Math.floor(limit) || 10));

    const r = await this.passages.withImap(mailboxId, async (client) => {
      const lock = await client.getMailboxLock(folder, { readOnly: true });
      const sources: { seq: number; source: Buffer }[] = [];
      try {
        const exists = client.mailbox ? client.mailbox.exists : 0;
        if (exists === 0) return [];
        for await (const msg of client.fetch(`${Math.max(1, exists - n + 1)}:*`, { source: true })) {
          if (msg.source) sources.push({ seq: msg.seq, source: msg.source });
        }
      } finally {
        lock.release();
      }
      // Les plus récents d'abord ; le modèle est appelé une fois la Boîte libérée.
      return sources.sort((a, b) => b.seq - a.seq).slice(0, n);
    });
    if (!r.ok) return r;

    const items: PreviewItem[] = [];
    control.progress(0, r.value.length);
    for (const { source } of r.value) {
      // Arrêt demandé : on garde ce qui a déjà été analysé.
      if (control.signal.aborted) break;
      const email = await parseEml(source);
      const d = await decideEmail({
        profile: content,
        email,
        clientFor: (pid) => this.providers.clientFor(pid, { mailboxId, profileId }),
      });
      items.push({
        subject: email.subject,
        from: email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address,
        date: email.date,
        categories: d.ok ? d.retained.map((id) => categoryPath(content.categories, id)) : [],
        action: d.ok ? computeAction(content, d.retained, email, m.root_folder) : null,
        justification: d.ok ? d.justification : "",
        error: d.ok ? null : d.error,
      });
      control.progress(items.length, r.value.length);
    }
    return { ok: true, folder, items };
  }
}
