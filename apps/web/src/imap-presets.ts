/**
 * Réglages IMAP des fournisseurs d'email courants, déduits de l'adresse : l'utilisateur n'a qu'à saisir
 * son adresse et son mot de passe. Tous en TLS sur le port 993. Une proposition reste modifiable.
 */
export type ImapPreset = { host: string; port: number; security: "tls"; label: string; note?: string };

const APP_PASSWORD =
  "Ce fournisseur exige un mot de passe d'application (à créer dans les réglages de sécurité du compte), pas votre mot de passe habituel.";

const PRESETS: { domains: string[]; host: string; label: string; note?: string }[] = [
  { domains: ["gmail.com", "googlemail.com"], host: "imap.gmail.com", label: "Gmail", note: APP_PASSWORD },
  {
    domains: ["outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr", "msn.com"],
    host: "outlook.office365.com",
    label: "Outlook",
  },
  {
    domains: ["yahoo.com", "yahoo.fr", "ymail.com"],
    host: "imap.mail.yahoo.com",
    label: "Yahoo",
    note: APP_PASSWORD,
  },
  {
    domains: ["icloud.com", "me.com", "mac.com"],
    host: "imap.mail.me.com",
    label: "iCloud",
    note: APP_PASSWORD,
  },
  { domains: ["orange.fr", "wanadoo.fr"], host: "imap.orange.fr", label: "Orange" },
  { domains: ["free.fr"], host: "imap.free.fr", label: "Free" },
  { domains: ["sfr.fr", "neuf.fr"], host: "imap.sfr.fr", label: "SFR" },
  { domains: ["laposte.net"], host: "imap.laposte.net", label: "La Poste" },
  { domains: ["gmx.fr", "gmx.com", "gmx.net"], host: "imap.gmx.net", label: "GMX" },
];

export function imapPresetFor(address: string): ImapPreset | null {
  const domain = /^[^@\s]+@([^@\s]+)$/.exec(address.trim())?.[1]?.toLowerCase();
  if (!domain) return null;
  const p = PRESETS.find((x) => x.domains.includes(domain));
  return p
    ? { host: p.host, port: 993, security: "tls", label: p.label, ...(p.note ? { note: p.note } : {}) }
    : null;
}
