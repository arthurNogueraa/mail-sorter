/**
 * Masquage optionnel avant l'envoi au Fournisseur : e-mails (domaine conservé, utile au classement),
 * téléphones, IBAN et numéros de carte. Une même valeur reçoit toujours le même jeton.
 */
export function maskSensitive(text: string): string {
  const tokens = new Map<string, string>();
  const counters: Record<string, number> = {};
  const tokenFor = (kind: string, value: string) => {
    const key = `${kind}:${value.replace(/\s/g, "").toLowerCase()}`;
    let t = tokens.get(key);
    if (!t) {
      counters[kind] = (counters[kind] ?? 0) + 1;
      t = `[${kind}_${counters[kind]}]`;
      tokens.set(key, t);
    }
    return t;
  };

  let out = text;
  // IBAN : 2 lettres, 2 chiffres, puis 11 à 30 caractères alphanumériques par groupes.
  out = out.replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g, (m) =>
    tokenFor("IBAN", m),
  );
  // Carte bancaire : 13 à 19 chiffres, groupés ou non.
  out = out.replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) =>
    m.replace(/\D/g, "").length >= 13 ? tokenFor("CARTE", m) : m,
  );
  // Téléphones : formats français et internationaux.
  out = out.replace(/(?:\+\d{2}\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/g, (m) => tokenFor("TEL", m));
  // E-mails : partie locale masquée, domaine conservé.
  out = out.replace(
    /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    (_m, local: string, domain: string) => `${tokenFor("EMAIL", `${local}@${domain}`)}@${domain}`,
  );
  return out;
}
