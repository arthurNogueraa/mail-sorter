/** Emplacement de la clé maîtresse : fichier (Docker), trousseau système (app installée, plus tard). */
export interface KeyStore {
  read(): Uint8Array | null;
  write(key: Uint8Array): void;
  /** Où se trouve la clé, pour les messages à l'administrateur. */
  describe(): string;
}
