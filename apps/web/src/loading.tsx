// États d'attente de la marque : le signe qui se dessine (loader), un halo bleu qui en fait le tour (attente d'un
// écran), l'écran d'ouverture (tuile au liseré de lumière tournant), des squelettes de liste et un bouton qui
// montre qu'il travaille. Les animations s'arrêtent quand le système demande de réduire les animations.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { BrandTile, MARK } from "./brand";
import { progressText, type TaskView } from "./tasks";

/** Le signe animé : le rabat se trace, puis les trois lignes se rangent l'une après l'autre. */
export function Loader({ size = 32, label }: { size?: number; label?: string }) {
  return (
    <svg
      className="loader"
      width={size}
      height={size}
      viewBox={MARK.viewBox}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <g fill="none" strokeWidth={MARK.stroke} strokeLinecap="round" strokeLinejoin="round">
        <path className="loader-flap" d={MARK.flap} pathLength={100} />
        {MARK.lines.map((l, i) => (
          <path
            key={l.y}
            className={`loader-line loader-line-${i + 1}`}
            d={`M7 ${l.y} H${l.x2}`}
            pathLength={100}
            style={{ opacity: l.opacity }}
          />
        ))}
      </g>
      <path className="loader-spark" d={MARK.spark} />
    </svg>
  );
}

/** Le signe qui se dessine, avec un halo bleu qui en fait le tour. */
export function HaloLoader({ size = 36 }: { size?: number }) {
  return (
    <span className="halo-loader" style={{ width: size, height: size }} aria-hidden="true">
      <span className="halo-orbit" />
      <Loader size={size} />
    </span>
  );
}

/** Ouverture de l'app : la tuile, un liseré de lumière qui tourne autour, un halo qui la suit, le nom. */
export function Splash({ label }: { label: string }) {
  return (
    <div className="splash" role="status" aria-label={label}>
      <span className="halo-loader">
        <span className="halo-orbit" />
        <BrandTile size={88} />
      </span>
      <span className="logo-word">Krino</span>
      <span className="muted small">{label}</span>
    </div>
  );
}

/** Attente d'un écran ou d'un panneau entier (`full` : ouverture de l'app). */
export function LoadingPanel({ label = "Chargement…", full = false }: { label?: string; full?: boolean }) {
  if (full)
    return (
      <div className="loading-panel full">
        <Splash label={label} />
      </div>
    );
  return (
    <div className="loading-panel" role="status">
      <HaloLoader size={36} />
      <span>{label}</span>
    </div>
  );
}

/** Lignes fantômes à la place d'une liste qui se charge. */
export function Skeleton({ rows = 4, label = "Chargement…" }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lignes fantômes identiques, sans identité propre.
        <div key={i} className="skeleton-row" style={{ animationDelay: `${i * 90}ms` }}>
          <span className="skeleton-dot" />
          <span className="skeleton-bar" style={{ width: `${70 - ((i * 13) % 35)}%` }} />
          <span className="skeleton-bar short" />
        </div>
      ))}
    </div>
  );
}

type BusyButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  busy: boolean;
  /** Libellé pendant le travail (« Test en cours… ») ; par défaut, le libellé normal. */
  busyLabel?: ReactNode;
};

/** Bouton qui se désactive et montre le loader tant que `busy`. */
export function BusyButton({
  busy,
  busyLabel,
  children,
  disabled,
  type = "button",
  ...rest
}: BusyButtonProps) {
  return (
    // biome-ignore lint/a11y/useButtonType: le type est fourni par l'appelant (défaut « button »).
    <button {...rest} type={type} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy && <Loader size={15} />}
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}

/** Progression d'une tâche de fond : loader, « 3 sur 12 », barre, et « Arrêter » si possible. */
export function TaskProgress({
  task,
  label,
  onCancel,
}: {
  task: TaskView | null;
  label: string;
  onCancel?: () => void;
}) {
  const total = task?.progress.total ?? null;
  return (
    <div className="task-progress" role="status" aria-label={label}>
      <Loader size={16} />
      <span>
        {label}
        {progressText(task) && <span className="muted"> · {progressText(task)}</span>}
      </span>
      {total ? (
        <progress className="thin" max={total} value={task?.progress.done ?? 0} />
      ) : (
        <span className="indeterminate" aria-hidden="true" />
      )}
      {onCancel && task?.status === "running" && (
        <button type="button" className="secondary small" onClick={onCancel}>
          Arrêter
        </button>
      )}
    </div>
  );
}
