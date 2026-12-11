// « Ranger ailleurs » : l'utilisateur corrige un rangement depuis l'Activité. L'email est déplacé vers le
// dossier de la Catégorie choisie (calculé par la Stratégie du Profil, comme pour un tri normal) et la
// correction devient un exemple épinglé du Profil, pour que les prochains tris en tiennent compte.
// Chaque correction est annulable : l'état précédent est gardé avec la décision.
import type { Database } from "bun:sqlite";
import {
  type Action,
  categoryPath,
  computeAction,
  emailBodyText,
  emailKey,
  imapPath,
  type PinnedExample,
} from "@mail-sorter/core";
import type { ImapFlow } from "imapflow";
import { parseEml } from "../decision/parse-eml";
import type { ProfileService } from "../profiles/profile-service";
import { applyInSelectedFolder, folderDelimiter } from "./action-executor";
import type { PassageService } from "./passage-service";

/** Au plus autant d'exemples issus de corrections dans un Profil : les plus anciens cèdent la place. */
export const MAX_CORRECTION_EXAMPLES = 20;

type DecisionRow = {
  id: number;
  mailbox_id: number;
  folder: string;
  uid: number;
  email_key: string;
  status: string;
  retained: string;
  action: string | null;
  destination: string | null;
  destination_uid: number | null;
  destination_uid_validity: string | null;
  profile_id: number;
  correction_previous: string | null;
};

/** État d'une décision avant correction : de quoi la rétablir à l'identique. */
type Snapshot = {
  status: string;
  retained: string;
  action: string | null;
  uid: number;
  destination: string | null;
  destinationUid: number | null;
  destinationUidValidity: string | null;
};

type Failure = { ok: false; status: 400 | 404 | 409 | 502; error: string };
type Result = { ok: true } | Failure;

class Refused extends Error {
  constructor(
    readonly status: 409 | 502,
    message: string,
  ) {
    super(message);
  }
}

/** Où se trouve l'email maintenant : dossier de destination s'il a été rangé, sinon son dossier d'origine. */
function location(d: Pick<DecisionRow, "status" | "folder" | "uid" | "destination" | "destination_uid">) {
  if (d.status === "applied" && d.destination && d.destination_uid)
    return { folder: d.destination, uid: d.destination_uid };
  return { folder: d.folder, uid: d.uid };
}

export class CorrectionService {
  constructor(
    private readonly db: Database,
    private readonly passages: PassageService,
    private readonly profiles: ProfileService,
    private readonly now: () => number,
  ) {}

  private row(id: number): DecisionRow | null {
    return this.db
      .query<DecisionRow, [number]>(
        `SELECT id, mailbox_id, folder, uid, email_key, status, retained, action, destination, destination_uid,
                destination_uid_validity, profile_id, correction_previous FROM decisions WHERE id = ?`,
      )
      .get(id);
  }

  /** Range l'email dans `categoryId` (ou le laisse dans son dossier d'origine si `null`). */
  async correct(decisionId: number, categoryId: string | null): Promise<Result> {
    const d = this.row(decisionId);
    if (!d) return { ok: false, status: 404, error: "Décision introuvable." };
    if (d.status === "undone" || d.status === "moved_by_user")
      return { ok: false, status: 409, error: "L'email a été déplacé entre-temps : il n'est plus suivi." };
    const profile = this.profiles.get(d.profile_id);
    if (!profile) return { ok: false, status: 404, error: "Profil introuvable." };
    const content = profile.version.content;
    if (categoryId !== null && !content.categories.some((c) => c.id === categoryId))
      return { ok: false, status: 400, error: "Catégorie inconnue dans ce Profil." };
    const rootFolder =
      this.db
        .query<{ root_folder: string | null }, [number]>("SELECT root_folder FROM mailboxes WHERE id = ?")
        .get(d.mailbox_id)?.root_folder ?? null;
    // En simulation, rien ne bouge dans la Boîte : la correction ne change que la décision et l'exemple.
    const simulated = d.status === "simulated";

    const done = await this.withEmail(d, async (client, email, here) => {
      const action: Action = categoryId
        ? computeAction(content, [categoryId], email, rootFolder)
        : { kind: "stay", reason: "category" };
      if (simulated) return { action, placed: null };
      return { action, placed: await this.place(client, d, here, action) };
    });
    if (!done.ok) return done;
    const { email, value } = done;
    const previous: Snapshot = {
      status: d.status,
      retained: d.retained,
      action: d.action,
      uid: d.uid,
      destination: d.destination,
      destinationUid: d.destination_uid,
      destinationUidValidity: d.destination_uid_validity,
    };
    const retained = categoryId
      ? [{ id: categoryId, path: categoryPath(content.categories, categoryId) }]
      : [];
    const placed = value.placed;
    this.db.run(
      `UPDATE decisions SET status = ?, retained = ?, action = ?, uid = ?, destination = ?, destination_uid = ?,
         destination_uid_validity = ?, applied_at = ?, corrected_at = ?, correction_previous = ? WHERE id = ?`,
      [
        simulated ? "simulated" : placed?.moved ? "applied" : "kept",
        JSON.stringify(retained),
        JSON.stringify(value.action),
        placed?.uid ?? d.uid,
        placed?.moved ? placed.destination : null,
        placed?.moved ? placed.destinationUid : null,
        placed?.moved ? placed.destinationUidValidity : null,
        new Date(this.now()).toISOString(),
        new Date(this.now()).toISOString(),
        // Corrections successives : on garde l'état d'avant la toute première, celui que l'Annulation rétablit.
        d.correction_previous ?? JSON.stringify(previous),
        d.id,
      ],
    );
    const example: PinnedExample = {
      decisionId: d.id,
      email: {
        from: email.from.name ? `${email.from.name} <${email.from.address}>` : email.from.address,
        subject: email.subject,
        date: email.date,
        text: emailBodyText(email).slice(0, 4000),
      },
      labels: categoryId ? [categoryId] : [],
    };
    const others = (content.pinnedExamples ?? []).filter((e) => e.decisionId !== d.id);
    const corrections = [...others.filter((e) => e.decisionId != null), example].slice(
      -MAX_CORRECTION_EXAMPLES,
    );
    await this.profiles.update(d.profile_id, profile.name, {
      ...content,
      pinnedExamples: [...others.filter((e) => e.decisionId == null), ...corrections],
    });
    return { ok: true };
  }

  /** Annule la correction : l'email revient où il était, la décision et le Profil aussi. */
  async undo(decisionId: number): Promise<Result> {
    const d = this.row(decisionId);
    if (!d) return { ok: false, status: 404, error: "Décision introuvable." };
    if (!d.correction_previous) return { ok: false, status: 409, error: "Aucune correction à annuler." };
    const prev = JSON.parse(d.correction_previous) as Snapshot;
    const back = prev.status === "applied" && prev.destination ? prev.destination : d.folder;

    const done = await this.withEmail(d, async (client, _email, here) => {
      if (d.status === "simulated" || here.folder === back) return { uid: here.uid, validity: null };
      const moved = await client.messageMove(String(here.uid), back, { uid: true });
      if (!moved) throw new Refused(502, "Le serveur a refusé le déplacement retour.");
      return {
        uid: moved.uidMap?.get(here.uid) ?? null,
        validity: moved.uidValidity === undefined ? null : String(moved.uidValidity),
      };
    });
    if (!done.ok) return done;
    const toDestination = back !== d.folder;
    this.db.run(
      `UPDATE decisions SET status = ?, retained = ?, action = ?, uid = ?, destination = ?, destination_uid = ?,
         destination_uid_validity = ?, corrected_at = NULL, correction_previous = NULL WHERE id = ?`,
      [
        prev.status,
        prev.retained,
        prev.action,
        toDestination ? prev.uid : (done.value.uid ?? prev.uid),
        prev.destination,
        toDestination ? done.value.uid : prev.destinationUid,
        toDestination ? done.value.validity : prev.destinationUidValidity,
        d.id,
      ],
    );
    const profile = this.profiles.get(d.profile_id);
    if (profile) {
      const content = profile.version.content;
      await this.profiles.update(d.profile_id, profile.name, {
        ...content,
        pinnedExamples: (content.pinnedExamples ?? []).filter((e) => e.decisionId !== d.id),
      });
    }
    return { ok: true };
  }

  /**
   * Ouvre la Boîte, sélectionne le dossier où se trouve l'email, vérifie que c'est bien lui (même clé)
   * et le lit, puis exécute `fn` dossier verrouillé.
   */
  private async withEmail<T>(
    d: DecisionRow,
    fn: (
      client: ImapFlow,
      email: Awaited<ReturnType<typeof parseEml>>,
      here: { folder: string; uid: number },
    ) => Promise<T>,
  ): Promise<{ ok: true; email: Awaited<ReturnType<typeof parseEml>>; value: T } | Failure> {
    const here = location(d);
    try {
      const r = await this.passages.withImap(d.mailbox_id, async (client) => {
        const lock = await client.getMailboxLock(here.folder).catch(() => null);
        if (!lock) throw new Refused(409, `Le dossier « ${here.folder} » n'existe plus.`);
        try {
          const msg = await client.fetchOne(
            String(here.uid),
            { uid: true, envelope: true, source: true, size: true },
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
          // biome-ignore lint/complexity/useOptionalChain: `msg` peut valoir false, pas seulement undefined.
          if (!msg || !msg.source || key !== d.email_key)
            throw new Refused(
              409,
              `L'email n'est plus dans « ${here.folder} » : il a été déplacé entre-temps.`,
            );
          const email = await parseEml(msg.source);
          return { email, value: await fn(client, email, here) };
        } finally {
          lock.release();
        }
      });
      if (!r.ok) return r;
      return { ok: true, ...r.value };
    } catch (e) {
      if (e instanceof Refused) return { ok: false, status: e.status, error: e.message };
      throw e;
    }
  }

  /** Déplace l'email (dossier verrouillé) selon l'Action ; « rester » le ramène dans son dossier d'origine. */
  private async place(
    client: ImapFlow,
    d: DecisionRow,
    here: { folder: string; uid: number },
    action: Action,
  ) {
    if (action.kind === "stay") {
      if (here.folder === d.folder) return { moved: false as const, uid: here.uid };
      const moved = await client.messageMove(String(here.uid), d.folder, { uid: true });
      if (!moved) throw new Refused(502, "Le serveur a refusé le déplacement.");
      return { moved: false as const, uid: moved.uidMap?.get(here.uid) ?? here.uid };
    }
    const delimiter = await folderDelimiter(client);
    if (imapPath(action.folder, delimiter) === here.folder && here.folder !== d.folder) {
      // Déjà au bon endroit : rien à déplacer.
      return {
        moved: true as const,
        uid: d.uid,
        destination: here.folder,
        destinationUid: d.destination_uid,
        destinationUidValidity: d.destination_uid_validity,
      };
    }
    const outcome = await applyInSelectedFolder(client, {
      uid: here.uid,
      emailKey: d.email_key,
      action,
      delimiter,
    });
    if (outcome.status === "failed") throw new Refused(502, outcome.error);
    if (outcome.status !== "applied") throw new Refused(409, "L'email a été déplacé entre-temps.");
    return {
      moved: true as const,
      uid: d.uid,
      destination: outcome.destination,
      destinationUid: outcome.destinationUid,
      destinationUidValidity: outcome.destinationUidValidity,
    };
  }
}
