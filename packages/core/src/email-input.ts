import { convert } from "html-to-text";

export type Address = { name?: string; address: string };
/** Email tel que l'application le connaît, indépendamment de sa source (IMAP, .eml). */
export type EmailMessage = {
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  date: string;
  text?: string;
  html?: string;
  attachments: { filename: string; mimeType: string }[];
  headers: { listId?: string; listUnsubscribe?: string };
};

/** Ce que le modèle voit d'un email : réglable par Profil (cases à cocher). */
export type InputSettings = {
  sender: boolean;
  recipients: boolean;
  subject: boolean;
  date: boolean;
  body: boolean;
  attachments: boolean;
  listHeaders: boolean;
  bodyMaxChars: number;
};

export const DEFAULT_INPUT_SETTINGS: InputSettings = {
  sender: true,
  recipients: true,
  subject: true,
  date: true,
  body: true,
  attachments: false,
  listHeaders: false,
  bodyMaxChars: 2000,
};

const formatAddress = (a: Address) => (a.name ? `${a.name} <${a.address}>` : a.address);

/** Retire la signature (« -- ») et la partie citée (lignes « > », « Le … a écrit : », « On … wrote: »). */
export function cleanBody(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (line === "-- " || line === "--") break;
    if (/^(Le |On ).+(a écrit|wrote)\s*:\s*$/.test(line.trim())) break;
    if (/^-{2,}\s*(Original Message|Message d'origine)/i.test(line.trim())) break;
    if (line.trimStart().startsWith(">")) continue;
    kept.push(line);
  }
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Corps lisible d'un email : texte, sinon HTML converti, sans signature ni partie citée. */
export function emailBodyText(email: EmailMessage): string {
  return cleanBody(email.text ?? (email.html ? convert(email.html, { wordwrap: false }) : ""));
}

export function prepareEmailInput(email: EmailMessage, s: InputSettings): string {
  const parts: string[] = [];
  if (s.sender) parts.push(`De : ${formatAddress(email.from)}`);
  if (s.recipients) {
    if (email.to.length) parts.push(`À : ${email.to.map(formatAddress).join(", ")}`);
    if (email.cc.length) parts.push(`Cc : ${email.cc.map(formatAddress).join(", ")}`);
  }
  if (s.subject) parts.push(`Sujet : ${email.subject}`);
  if (s.date) parts.push(`Date : ${email.date}`);
  if (s.attachments && email.attachments.length) {
    parts.push(
      `Pièces jointes : ${email.attachments.map((a) => `${a.filename} (${a.mimeType})`).join(", ")}`,
    );
  }
  if (s.listHeaders) {
    if (email.headers.listId) parts.push(`List-Id : ${email.headers.listId}`);
    if (email.headers.listUnsubscribe) parts.push(`List-Unsubscribe : ${email.headers.listUnsubscribe}`);
  }
  if (s.body) {
    const body = emailBodyText(email);
    parts.push("", body.length > s.bodyMaxChars ? `${body.slice(0, s.bodyMaxChars)}…` : body);
  }
  return parts.join("\n");
}
