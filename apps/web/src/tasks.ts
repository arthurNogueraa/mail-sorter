// Suivi des tâches de fond du serveur (« Trier maintenant », Aperçu, imports) : la requête de départ répond
// tout de suite (202) avec la tâche ; on l'interroge jusqu'à la fin, en montrant la progression.
import { api } from "./api";

export type TaskView = {
  id: string;
  kind: "passage" | "preview" | "import";
  label: string;
  mailboxId: number | null;
  status: "running" | "done" | "failed" | "cancelled";
  progress: { done: number; total: number | null };
  httpStatus: number | null;
  result: unknown;
  error: string | null;
};

const POLL_MS = 700;

const isTask = (d: unknown): d is TaskView =>
  typeof d === "object" && d !== null && "id" in d && "progress" in d && "status" in d;

/**
 * Attend la fin d'une tâche démarrée par `start` et renvoie son résultat sous la forme d'une réponse
 * ordinaire (`status`, `data`), ce qui permet aux écrans de traiter le résultat comme avant. Une réponse qui
 * n'est pas une tâche (refus immédiat, ancien serveur) est renvoyée telle quelle.
 */
export async function followTask<T>(
  start: { status: number; data: unknown },
  onProgress?: (task: TaskView) => void,
): Promise<{ status: number; data: T; task: TaskView | null }> {
  if (start.status !== 202 || !isTask(start.data))
    return { ...(start as { status: number; data: T }), task: null };
  let task = start.data;
  onProgress?.(task);
  while (task.status === "running") {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const r = await api<TaskView>("GET", `/api/tasks/${task.id}`);
    // Serveur momentanément injoignable : le bandeau de connexion s'affiche, on continue d'attendre.
    if (r.status === 0) continue;
    if (r.status === 404 || !isTask(r.data))
      return {
        status: 410,
        data: { error: "Le suivi de la tâche a été perdu (serveur redémarré). Relancez-la." } as T,
        task: null,
      };
    task = r.data;
    onProgress?.(task);
  }
  const ok = task.httpStatus === 200;
  return {
    status: task.httpStatus ?? 500,
    data: (ok ? task.result : { error: task.error ?? "La tâche a échoué." }) as T,
    task,
  };
}

export function cancelTask(id: string) {
  return api<TaskView>("POST", `/api/tasks/${id}/cancel`);
}

/** « 3 sur 12 » quand le total est connu. */
export function progressText(t: TaskView | null): string {
  if (!t || t.progress.total === null || t.progress.total === 0) return "";
  return `${t.progress.done} sur ${t.progress.total}`;
}
