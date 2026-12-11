export type AuthStatus = {
  setupRequired: boolean;
  authenticated: boolean;
  insecureTransport: boolean;
  totpEnabled: boolean;
  /** App installée : accès par le jeton de la coquille, pas de compte admin. */
  desktop?: boolean;
};

export async function api<T = unknown>(
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; data: T }> {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : undefined) as T };
}
