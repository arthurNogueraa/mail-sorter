import { type Action, emailKey, imapPath, imapPathLevels } from "@mail-sorter/core";
import type { ImapFlow } from "imapflow";

export type ApplyOutcome =
  | {
      status: "applied";
      destination: string;
      destinationUid: number | null;
      destinationUidValidity: string | null;
    }
  | { status: "kept" }
  | { status: "moved_by_user" }
  | { status: "failed"; error: string };

/**
 * Applique une Action sur un email du dossier **déjà sélectionné** (le verrou est tenu par l'appelant) :
 * vérifie que l'email est toujours là, crée le dossier de destination à la demande, puis le déplace
 * (MOVE ; imapflow se replie sur COPY + UID EXPUNGE si le serveur n'a pas MOVE).
 */
export async function applyInSelectedFolder(
  client: ImapFlow,
  target: { uid: number; emailKey: string; action: Action; delimiter: string },
): Promise<ApplyOutcome> {
  const msg = await client.fetchOne(
    String(target.uid),
    { uid: true, envelope: true, size: true },
    { uid: true },
  );
  const key =
    msg &&
    emailKey({
      messageId: msg.envelope?.messageId,
      from: msg.envelope?.from?.[0]?.address,
      date: msg.envelope?.date ? new Date(msg.envelope.date).toISOString() : undefined,
      subject: msg.envelope?.subject,
      size: msg.size,
    });
  if (!msg || key !== target.emailKey) return { status: "moved_by_user" };
  if (target.action.kind === "stay") return { status: "kept" };

  const destination = imapPath(target.action.folder, target.delimiter);
  try {
    for (const level of imapPathLevels(target.action.folder, target.delimiter)) {
      // Création idempotente : un dossier existant n'est pas une erreur.
      await client.mailboxCreate(level).catch((e: { serverResponseCode?: string; responseText?: string }) => {
        if (e.serverResponseCode !== "ALREADYEXISTS" && !/exist/i.test(e.responseText ?? "")) throw e;
      });
    }
    const moved = await client.messageMove(String(target.uid), destination, { uid: true });
    if (!moved)
      return { status: "failed", error: `Déplacement vers « ${destination} » refusé par le serveur.` };
    // COPYUID : nouvel UID dans le dossier de destination, gardé pour une éventuelle Annulation.
    const destinationUid = moved.uidMap?.get(target.uid) ?? null;
    const destinationUidValidity = moved.uidValidity ? String(moved.uidValidity) : null;
    return { status: "applied", destination, destinationUid, destinationUidValidity };
  } catch (e) {
    return { status: "failed", error: `Action impossible (${destination}) : ${(e as Error).message}` };
  }
}

/** Séparateur de dossiers de la Boîte (celui d'INBOX, « / » par défaut). */
export async function folderDelimiter(client: ImapFlow): Promise<string> {
  const list = await client.list();
  return list.find((f) => f.path.toUpperCase() === "INBOX")?.delimiter ?? list[0]?.delimiter ?? "/";
}
