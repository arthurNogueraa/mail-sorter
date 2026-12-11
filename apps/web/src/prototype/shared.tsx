// PROTOTYPE (branche prototype/ux-accueil, jetable) : état local commun, icônes et sélecteur de variante.
// Aucune écriture sur le serveur : corriger un rangement ne fait que modifier l'état en mémoire.
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { FOLDERS, MAILS, type Mail } from "./data";

export type Toast = { text: string; undo?: () => void } | null;

export function useMails() {
  const [mails, setMails] = useState<Mail[]>(MAILS);
  const [toast, setToast] = useState<Toast>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  const move = useCallback((id: string, folder: string) => {
    setMails((prev) => {
      const before = prev.find((m) => m.id === id);
      if (!before) return prev;
      const next = prev.map((m) =>
        m.id === id
          ? {
              ...m,
              folder,
              status: folder === "inbox" ? ("laissé" as const) : ("rangé" as const),
              confidence: 1,
            }
          : m,
      );
      const name = FOLDERS.find((f) => f.id === folder)?.name ?? folder;
      setToast({
        text: `Déplacé vers ${name}. mail-sorter s'en souviendra pour ${before.email.split("@")[1]}.`,
        undo: () => setMails(prev),
      });
      return next;
    });
  }, []);
  const approve = useCallback((id: string) => {
    setMails((prev) => {
      setToast({ text: "Merci, c'est noté.", undo: () => setMails(prev) });
      return prev.map((m) => (m.id === id ? { ...m, status: "rangé" as const, confidence: 1 } : m));
    });
  }, []);
  return { mails, move, approve, toast, setToast };
}

const paths: Record<string, ReactNode> = {
  home: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  sort: <path d="M4 6h16M7 12h10M10 18h4" />,
  inbox: <path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  pulse: <path d="M3 12h4l2-6 4 12 2-6h6" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};

export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function initials(name: string) {
  return name
    .split(/[\s·]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

const VARIANTS = [
  { key: "A", name: "Épuré" },
  { key: "B", name: "Console" },
  { key: "C", name: "Récit" },
] as const;

/** Barre flottante du prototype : ← → pour changer de variante (hors champ de saisie). */
export function PrototypeSwitcher({ current }: { current: string }) {
  const i = Math.max(
    0,
    VARIANTS.findIndex((v) => v.key === current),
  );
  const go = useCallback(
    (delta: number) => {
      const next = VARIANTS[(i + delta + VARIANTS.length) % VARIANTS.length];
      const url = new URL(window.location.href);
      url.searchParams.set("variant", next.key);
      window.location.href = url.toString();
    },
    [i],
  );
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft") go(-1);
      if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [go]);
  return (
    <div className="proto-switcher" role="toolbar" aria-label="Variantes du prototype">
      <button type="button" onClick={() => go(-1)} aria-label="Variante précédente">
        ←
      </button>
      <span>
        {VARIANTS[i].key} · {VARIANTS[i].name}
      </span>
      <button type="button" onClick={() => go(1)} aria-label="Variante suivante">
        →
      </button>
    </div>
  );
}
