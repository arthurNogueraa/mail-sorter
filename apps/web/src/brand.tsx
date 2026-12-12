// Identité « Premium sombre » (charte : docs/charte.md, sources : design/brand). Le signe : le rabat d'une
// enveloppe posé sur trois lignes rangées, de la plus longue à la plus courte.
import { useId } from "react";

/** Géométrie du signe (repère 64 × 64), partagée par le logo et les loaders animés. */
export const MARK = {
  viewBox: "0 0 64 64",
  flap: "M7 9.5 L32 27 L57 9.5",
  lines: [
    { x2: 57, y: 38.5, opacity: 1 },
    { x2: 43, y: 48.5, opacity: 0.6 },
    { x2: 30, y: 58.5, opacity: 0.3 },
  ],
  stroke: 6.5,
} as const;

export function BrandMark({ size = 24, title }: { size?: number; title?: string }) {
  const id = useId();
  return (
    <svg
      className="brand-glyph"
      width={size}
      height={size}
      viewBox={MARK.viewBox}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="64" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--brand-from)" />
          <stop offset="1" stopColor="var(--brand-to)" />
        </linearGradient>
      </defs>
      <g
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth={MARK.stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={MARK.flap} />
        {MARK.lines.map((l) => (
          <path key={l.y} d={`M7 ${l.y} H${l.x2}`} opacity={l.opacity} />
        ))}
      </g>
    </svg>
  );
}

/** Signe + nom, pour la barre du haut, la connexion et l'assistant. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <span className="logo">
      <BrandMark size={size} />
      <span className="logo-word">
        mail<span>sorter</span>
      </span>
    </span>
  );
}

/** Tuile d'app (fond nuit + signe), comme l'icône du système. */
export function BrandTile({ size = 56 }: { size?: number }) {
  return (
    <span className="brand-tile" style={{ width: size, height: size }} aria-hidden="true">
      <BrandMark size={Math.round(size * 0.6)} />
    </span>
  );
}
