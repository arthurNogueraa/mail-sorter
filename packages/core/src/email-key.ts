import { createHash } from "node:crypto";

export type EmailKeyInput = {
  messageId?: string | null;
  from?: string;
  date?: string;
  subject?: string;
  size?: number;
};

/** Clé du registre « déjà traité » : Message-ID normalisé, sinon empreinte des métadonnées. */
export function emailKey(m: EmailKeyInput): string {
  const mid = m.messageId?.trim().replace(/^<|>$/g, "").trim().toLowerCase();
  if (mid) return `mid:${mid}`;
  const material = [m.from ?? "", m.date ?? "", m.subject ?? "", String(m.size ?? "")].join("\u0000");
  return `fp:${createHash("sha256").update(material).digest("hex").slice(0, 32)}`;
}
