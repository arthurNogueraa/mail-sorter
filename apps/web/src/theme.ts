// Thème de l'interface : sombre par défaut (identité « Premium sombre »), clair ou celui du système au choix.
// Préférence d'affichage propre à ce navigateur : gardée en stockage local, sans incidence si indisponible.
export type ThemeChoice = "dark" | "light" | "system";
const KEY = "mail-sorter.theme";

export function readTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(choice: ThemeChoice = readTheme()) {
  document.documentElement.dataset.theme = choice;
}

export function saveTheme(choice: ThemeChoice) {
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    // Stockage indisponible (navigation privée…) : le choix vaut pour cette session seulement.
  }
  applyTheme(choice);
}
