import { count } from "@mail-sorter/core";
// Outil de dev : `mail-sorter mailboxes …`. N'affiche jamais un mot de passe.
import type { MailboxesAction } from "../launch-args";
import type { PassageService } from "../passages/passage-service";
import type { MailboxService } from "./mailbox-service";

export async function runMailboxesCli(
  service: MailboxService,
  action: MailboxesAction,
  passages?: PassageService,
): Promise<number> {
  if ((action.name === "activate" || action.name === "passage") && passages) {
    if (action.name === "activate") {
      const r = await passages.activate(action.mailboxId);
      if (!r.ok) return fail(r.error);
      console.log(
        `Boîte ${action.mailboxId} activée : seuls les emails arrivés à partir de maintenant seront examinés` +
          (r.mode === "simulation"
            ? " (Mode simulation : rien ne sera déplacé)."
            : r.mode === "review"
              ? " (Avec validation : chaque déplacement attendra votre accord)."
              : " (Automatique : les emails seront rangés sans validation)."),
      );
      return 0;
    }
    const r = await passages.run(action.mailboxId);
    if (!r.ok) return fail(r.error);
    const s = r.summary;
    console.log(
      `Passage terminé : ${count(s.examined, "examiné", "examinés")}, ${count(s.decided, "classé", "classés")}, ${count(s.skipped, "déjà traité", "déjà traités")}, ` +
        `${s.failed} en échec, ${s.remaining} en attente du prochain Passage.`,
    );
    if (s.uidValidityResets.length)
      console.log(`Point de départ réinitialisé (UIDVALIDITY) : ${s.uidValidityResets.join(", ")}`);
    for (const d of (
      passages.journal(action.mailboxId, Math.max(1, s.decided + s.failed)) as JournalEntry[]
    ).reverse()) {
      const where =
        d.status === "failed"
          ? `échec : ${d.error}`
          : `${d.retained.map((x) => x.path).join(", ") || "aucune Catégorie"} → ${
              d.action?.kind === "move" ? (d.action.folder ?? []).join("/") : "rester en place"
            }`;
      console.log(`  « ${d.subject} » : ${where}`);
    }
    return 0;
  }
  if (action.name === "list") {
    const all = service.list();
    if (all.length === 0) console.log("Aucune Boîte.");
    for (const m of all) {
      const state = m.state.status === "active" ? "active" : `en pause (${m.state.reason})`;
      console.log(
        `${m.id}\t${m.name}\t${m.username}@${m.host}:${m.port} (${m.security})\tsurveille ${m.watchedFolders.join(", ")}\t${state}`,
      );
    }
    return 0;
  }
  const r = await service.test(action.mailboxId);
  if (!r) {
    console.error(`Boîte ${action.mailboxId} introuvable.`);
    return 1;
  }
  if (r.ok) {
    console.log(`OK. Capacités : ${r.capabilities.join(" ")}`);
    for (const f of r.folders) console.log(`  ${f.path}${f.specialUse ? ` (${f.specialUse})` : ""}`);
    return 0;
  }
  console.error(`Échec (${r.kind}) : ${r.error}`);
  if (r.kind === "untrusted-certificate") console.error(`Empreinte à épingler : ${r.fingerprint}`);
  return 1;
}

type JournalEntry = {
  subject: string;
  status: string;
  error: string | null;
  retained: { path: string }[];
  action: { kind: string; folder?: string[] } | null;
};

function fail(message: string): number {
  console.error(`Échec : ${message}`);
  return 1;
}
