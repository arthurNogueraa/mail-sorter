// Illustrations des états vides, dans la charte (modèle dessiné dans VectorCraft : design/brand, planche
// « vide-activite ») : halo champagne, tuile nuit, motif au trait champagne, deux éclats qui scintillent.
import { type ReactNode, useId } from "react";

export type EmptyKind = "activity" | "mailboxes" | "rules" | "bench";

const GLYPHS: Record<EmptyKind, (stroke: string) => ReactNode> = {
  // Le signe, lignes encore vides : rien n'a été trié.
  activity: (stroke) => (
    <>
      <polyline points="74,42 100,60 126,42" stroke={stroke} />
      <line x1="74" y1="76" x2="126" y2="76" strokeDasharray="1 10" opacity="0.7" />
      <line x1="74" y1="90" x2="108" y2="90" strokeDasharray="1 10" opacity="0.4" />
    </>
  ),
  // Un bac de réception, prêt à être relié.
  mailboxes: (stroke) => (
    <>
      <path d="M76 66 L86 46 H114 L124 66 V92 H76 Z" stroke={stroke} strokeWidth="4" />
      <path d="M76 66 H90 L94 74 H106 L110 66 H124" stroke={stroke} strokeWidth="4" />
    </>
  ),
  // Un arbre de Catégories : une racine, deux branches.
  rules: (stroke) => (
    <>
      <path d="M82 46 V90 M82 62 H96 M82 88 H96" stroke={stroke} strokeWidth="4" />
      <circle cx="82" cy="44" r="5" fill="currentColor" stroke="none" />
      <line x1="104" y1="62" x2="124" y2="62" />
      <line x1="104" y1="88" x2="116" y2="88" opacity="0.6" />
    </>
  ),
  // Une liste cochée : des emails étiquetés pour comparer.
  bench: (stroke) => (
    <>
      <polyline points="74,48 79,53 88,43" stroke={stroke} strokeWidth="4" />
      <line x1="96" y1="48" x2="126" y2="48" />
      <polyline points="74,68 79,73 88,63" stroke={stroke} strokeWidth="4" />
      <line x1="96" y1="68" x2="118" y2="68" opacity="0.7" />
      <line x1="74" y1="90" x2="88" y2="90" strokeDasharray="1 8" opacity="0.4" />
      <line x1="96" y1="90" x2="112" y2="90" opacity="0.4" />
    </>
  ),
};

export function EmptyIllustration({ kind }: { kind: EmptyKind }) {
  const id = useId();
  return (
    <svg className="empty-illustration" width="200" height="140" viewBox="0 0 200 140" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}h`}>
          <stop offset="0" stopColor="var(--accent)" stopOpacity="0.24" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}g`} x1="70" y1="0" x2="130" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--brand-from)" />
          <stop offset="1" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="70" r="66" fill={`url(#${id}h)`} />
      <rect x="62" y="28" width="76" height="80" rx="9" fill="#11141c" stroke="#3a4053" strokeWidth="2.5" />
      <g
        fill="none"
        stroke="var(--brand-from)"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
        color="var(--brand-from)"
      >
        {GLYPHS[kind](`url(#${id}g)`)}
      </g>
      <polygon
        className="twinkle"
        points="150,21 151.8,26.2 157,28 151.8,29.8 150,35 148.2,29.8 143,28 148.2,26.2"
        fill="var(--brand-from)"
      />
      <polygon
        className="twinkle late"
        points="52,95.5 53.1,98.9 56.5,100 53.1,101.1 52,104.5 50.9,101.1 47.5,100 50.9,98.9"
        fill="var(--brand-to)"
        opacity="0.7"
      />
    </svg>
  );
}
