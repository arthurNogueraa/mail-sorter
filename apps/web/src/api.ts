import { connection } from "./connection";

export type AuthStatus = {
  setupRequired: boolean;
  authenticated: boolean;
  insecureTransport: boolean;
  totpEnabled: boolean;
  /** App installée : accès par le jeton de la coquille, pas de compte admin. */
  desktop?: boolean;
};

/** Code renvoyé quand le serveur n'a pas répondu (réseau coupé, serveur arrêté). */
export const NO_RESPONSE = 0;

/**
 * Appel à l'API. Ne lève jamais d'exception : une panne réseau donne `status: 0` et une réponse illisible un
 * statut d'erreur, avec dans les deux cas `data.error` en français. Ainsi un bouton « en cours » est toujours
 * libéré et l'écran affiche une erreur au lieu de disparaître.
 */
export async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    connection.reportFailure();
    return {
      status: NO_RESPONSE,
      data: { error: "Le serveur ne répond pas. Nouvelle tentative automatique en cours." } as T,
    };
  }
  connection.reportSuccess();
  const text = await res.text().catch(() => "");
  if (!text) return { status: res.status, data: undefined as T };
  try {
    return { status: res.status, data: JSON.parse(text) as T };
  } catch {
    return {
      status: res.ok ? 502 : res.status,
      data: { error: `Réponse inattendue du serveur (code ${res.status}).` } as T,
    };
  }
}

/** Envoi de fichiers (multipart), avec la même gestion d'erreur que `api`. */
export async function apiForm<T = unknown>(
  path: string,
  form: FormData,
): Promise<{ status: number; data: T }> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", body: form, credentials: "same-origin" });
  } catch {
    connection.reportFailure();
    return {
      status: NO_RESPONSE,
      data: { error: "Le serveur ne répond pas. Réessayez dans un instant." } as T,
    };
  }
  connection.reportSuccess();
  const text = await res.text().catch(() => "");
  try {
    return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T };
  } catch {
    return { status: 502, data: { error: `Réponse inattendue du serveur (code ${res.status}).` } as T };
  }
}

/** La réponse est-elle une liste ? (une erreur renvoie un objet `{ error }`, jamais un tableau). */
export function listOf<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : [];
}
