import type { EmailMessage } from "@mail-sorter/core";
import PostalMime from "postal-mime";

/** Source brute RFC 822 (fichier .eml ou source IMAP) → EmailMessage du domaine. */
export async function parseEml(source: string | Uint8Array): Promise<EmailMessage> {
  const m = await PostalMime.parse(source);
  const header = (name: string) => m.headers.find((h) => h.key === name)?.value;
  const addr = (a?: { name?: string; address?: string }) => ({
    ...(a?.name ? { name: a.name } : {}),
    address: a?.address ?? "",
  });
  return {
    from: addr(m.from),
    to: (m.to ?? []).map(addr),
    cc: (m.cc ?? []).map(addr),
    subject: m.subject ?? "",
    date: m.date ? new Date(m.date).toISOString() : "",
    text: m.text || undefined,
    html: m.html || undefined,
    attachments: m.attachments.map((a) => ({ filename: a.filename ?? "(sans nom)", mimeType: a.mimeType })),
    headers: { listId: header("list-id"), listUnsubscribe: header("list-unsubscribe") },
  };
}
