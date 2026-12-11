type Parsed = { core: [number, number, number]; pre: string | null };

function parse(v: string): Parsed | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim());
  if (!m) return null;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ?? null };
}

/**
 * Vrai si `candidate` est une version plus récente que `current` et peut être proposée. Une préversion
 * n'est jamais proposée (seules les versions stables le sont) ; une version stable remplace sa préversion.
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parse(candidate);
  const b = parse(current);
  if (!a || !b || a.pre) return false;
  for (let i = 0; i < 3; i++) {
    const x = a.core[i] as number;
    const y = b.core[i] as number;
    if (x !== y) return x > y;
  }
  // Même numéro : la version stable l'emporte sur une préversion installée.
  return b.pre !== null;
}
