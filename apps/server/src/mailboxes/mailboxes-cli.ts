// Outil de dev : `mail-sorter mailboxes …`. N'affiche jamais un mot de passe.
import type { MailboxesAction } from "../launch-args";
import type { MailboxService } from "./mailbox-service";

export async function runMailboxesCli(service: MailboxService, action: MailboxesAction): Promise<number> {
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
