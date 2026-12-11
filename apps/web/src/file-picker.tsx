import { type ChangeEvent, type InputHTMLAttributes, useState } from "react";

/**
 * Sélecteur de fichiers en français : le bouton natif affiche la langue du navigateur (« Choose Files »).
 * Le vrai champ reste dans la page (invisible) et porte le libellé, pour les lecteurs d'écran et les tests.
 */
export function FilePicker({
  label,
  onChange,
  ...input
}: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [names, setNames] = useState<string[]>([]);
  function change(e: ChangeEvent<HTMLInputElement>) {
    setNames([...(e.target.files ?? [])].map((f) => f.name));
    onChange?.(e);
  }
  const several = Boolean(input.multiple);
  return (
    <label className="file-picker">
      <span>{label}</span>
      <span className="file-box">
        <input {...input} type="file" aria-label={label} className="sr-only" onChange={change} />
        <span className="button small" aria-hidden="true">
          {several ? "Choisir des fichiers" : "Choisir un fichier"}
        </span>
        <span className="muted" aria-hidden="true">
          {names.length === 0
            ? "Aucun fichier choisi"
            : names.length === 1
              ? names[0]
              : `${names.length} fichiers choisis`}
        </span>
      </span>
    </label>
  );
}
