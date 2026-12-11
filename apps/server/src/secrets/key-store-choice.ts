/**
 * Où ranger la clé maîtresse au démarrage. Le serveur Docker utilise toujours un fichier. L'app installée
 * utilise le trousseau du système, sauf s'il n'existe pas (repli sur fichier). Si l'installation utilisait
 * déjà le trousseau et qu'il est devenu inaccessible (accès refusé, verrouillé), on refuse de démarrer :
 * repartir d'une clé neuve rendrait tous les secrets illisibles.
 */
export function chooseKeyStore(o: {
  desktop: boolean;
  keychainAvailable: boolean;
  previous: string | undefined;
}): "keychain" | "file" | "refuse" {
  if (!o.desktop) return "file";
  if (o.keychainAvailable) return "keychain";
  return o.previous === "keychain" ? "refuse" : "file";
}
