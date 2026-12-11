/** Segments d'une Action → chemin IMAP : le séparateur de la Boîte est remplacé par « _ » à l'intérieur d'un segment. */
export function imapPath(segments: string[], delimiter: string): string {
  return segments.map((s) => s.split(delimiter).join("_")).join(delimiter);
}

/** Chemins de chaque niveau, du premier parent jusqu'au dossier final (pour les créer dans l'ordre). */
export function imapPathLevels(segments: string[], delimiter: string): string[] {
  return segments.map((_, i) => imapPath(segments.slice(0, i + 1), delimiter));
}
