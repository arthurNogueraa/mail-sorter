/**
 * Métriques d'une Comparaison de Profils (voir la note de recherche « Métriques multi-étiquettes ») :
 * intervalle de Wilson, McNemar mid-p, correction de Holm, bootstrap apparié (graine fixe),
 * exact match, micro et macro-F1, score hiérarchique, verdict.
 */

/** Intervalle de confiance de Wilson à 95 % pour une proportion. */
export function wilson(successes: number, n: number, z = 1.959964): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const p = successes / n;
  const z2 = z * z;
  const center = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

function binomialPmfHalf(n: number): number[] {
  // Coefficients binomiaux en log pour rester exact sur de grands n.
  const logFact = [0];
  for (let i = 1; i <= n; i++) logFact[i] = (logFact[i - 1] ?? 0) + Math.log(i);
  return Array.from({ length: n + 1 }, (_, k) =>
    Math.exp((logFact[n] ?? 0) - (logFact[k] ?? 0) - (logFact[n - k] ?? 0) - n * Math.LN2),
  );
}

/** Test de McNemar en mid-p, bilatéral, à partir des désaccords (A juste et B faux, B juste et A faux). */
export function mcnemarMidP(n01: number, n10: number): number {
  const n = n01 + n10;
  if (n === 0) return 1;
  const k = Math.min(n01, n10);
  const pmf = binomialPmfHalf(n);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += pmf[i] ?? 0;
  const exact = Math.min(1, 2 * tail);
  return Math.max(0, Math.min(1, exact - (pmf[k] ?? 0)));
}

/** p-valeurs ajustées par la méthode de Holm (ordre d'origine conservé). */
export function holm(pvalues: number[]): number[] {
  const m = pvalues.length;
  const order = pvalues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m).fill(1);
  let running = 0;
  order.forEach(({ p, i }, rank) => {
    running = Math.max(running, Math.min(1, (m - rank) * p));
    adjusted[i] = Math.round(running * 1e12) / 1e12;
  });
  return adjusted;
}

/** Générateur pseudo-aléatoire à graine (mulberry32) : un bootstrap reproductible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Bootstrap apparié (Koehn 2004) : `stat` reçoit des indices d'emails tirés avec remise et renvoie
 * l'écart mesuré sur ce tirage. Intervalle percentile 2,5 % – 97,5 %.
 */
export function pairedBootstrap(
  n: number,
  stat: (indices: number[]) => number,
  opts: { iterations?: number; seed?: number } = {},
): { estimate: number; low: number; high: number } {
  const all = Array.from({ length: n }, (_, i) => i);
  const estimate = n ? stat(all) : 0;
  if (n === 0) return { estimate: 0, low: 0, high: 0 };
  const random = rng(opts.seed ?? 20261211);
  const samples: number[] = [];
  for (let it = 0; it < (opts.iterations ?? 1000); it++) {
    const idx = Array.from({ length: n }, () => Math.floor(random() * n));
    samples.push(stat(idx));
  }
  samples.sort((a, b) => a - b);
  const at = (q: number) =>
    samples[Math.min(samples.length - 1, Math.max(0, Math.floor(q * samples.length)))] ?? 0;
  return { estimate, low: at(0.025), high: at(0.975) };
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** 1 si les Catégories prédites sont exactement les Catégories attendues, sinon 0 (par email). */
export function exactMatch(pred: string[][], gold: string[][]): number[] {
  return gold.map((g, i) => (sameSet(pred[i] ?? [], g) ? 1 : 0));
}

export type CategoryScore = { id: string; precision: number; recall: number; f1: number; support: number };
const f1Of = (tp: number, fp: number, fn: number) => {
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  return { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0 };
};

function counts(pred: string[][], gold: string[][], id: string) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  gold.forEach((g, i) => {
    const p = pred[i] ?? [];
    const inGold = g.includes(id);
    const inPred = p.includes(id);
    if (inGold && inPred) tp++;
    else if (inPred) fp++;
    else if (inGold) fn++;
  });
  return { tp, fp, fn };
}

/** Précision, rappel, F1 et support pour chaque Catégorie. */
export function categoryScores(pred: string[][], gold: string[][], ids: string[]): CategoryScore[] {
  return ids.map((id) => {
    const { tp, fp, fn } = counts(pred, gold, id);
    return { id, ...f1Of(tp, fp, fn), support: tp + fn };
  });
}

/** Micro-F1 (tous les couples email × Catégorie) et macro-F1 (moyenne des F1 par Catégorie). */
export function microMacroF1(
  pred: string[][],
  gold: string[][],
  ids: string[],
): { micro: number; macro: number } {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const perCat = ids.map((id) => {
    const c = counts(pred, gold, id);
    tp += c.tp;
    fp += c.fp;
    fn += c.fn;
    return f1Of(c.tp, c.fp, c.fn).f1;
  });
  return {
    micro: f1Of(tp, fp, fn).f1,
    macro: ids.length ? perCat.reduce((a, b) => a + b, 0) / ids.length : 0,
  };
}

/**
 * Score hiérarchique par email : 1 point par Catégorie attendue trouvée, ½ point si seul son parent est
 * trouvé, divisé par le plus grand des deux ensembles (une Catégorie en trop coûte).
 */
export function hierarchicalScore(
  pred: string[][],
  gold: string[][],
  parentOf: (id: string) => string | null,
): number[] {
  return gold.map((g, i) => {
    const p = pred[i] ?? [];
    if (g.length === 0 && p.length === 0) return 1;
    let credit = 0;
    for (const id of g) {
      if (p.includes(id)) credit += 1;
      else {
        const parent = parentOf(id);
        if (parent && p.includes(parent)) credit += 0.5;
      }
    }
    return credit / Math.max(g.length, p.length);
  });
}

export type Verdict = {
  kind: "single" | "too-small" | "winner" | "no-difference";
  text: string;
  /** Moins de 100 emails : verdict fragile. */
  warning?: string;
  best?: string;
  /** Comparaison de chaque autre Profil au meilleur (Action juste 0/1 par email). */
  versusBest: {
    name: string;
    n01: number;
    n10: number;
    p: number;
    pHolm: number;
    delta: { estimate: number; low: number; high: number };
  }[];
};

const pct = (x: number) => `${Math.round(x * 100)} %`;
const pts = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1).replace(".", ",")} pts`;

/**
 * Verdict sur l'exactitude de l'Action : chaque Profil est comparé au meilleur (McNemar mid-p, Holm,
 * écart par bootstrap apparié). Un gagnant n'est désigné que si tous les écarts sont démontrés.
 */
export function verdict(profiles: { name: string; correct: number[] }[]): Verdict {
  const n = profiles[0]?.correct.length ?? 0;
  const acc = (c: number[]) => (c.length ? c.reduce((a, b) => a + b, 0) / c.length : 0);
  if (profiles.length < 2) {
    return {
      kind: "single",
      text: `${pct(acc(profiles[0]?.correct ?? []))} d'Actions justes sur ${n} emails.`,
      versusBest: [],
    };
  }
  if (n < 50) {
    return {
      kind: "too-small",
      text: `Pas de verdict : il faut au moins 50 emails étiquetés (${n} pour l'instant).`,
      versusBest: [],
    };
  }
  const ranked = [...profiles].sort((a, b) => acc(b.correct) - acc(a.correct));
  const best = ranked[0] as (typeof profiles)[number];
  const others = ranked.slice(1);
  const raw = others.map((o) => {
    let n01 = 0;
    let n10 = 0;
    best.correct.forEach((b, i) => {
      const x = o.correct[i] ?? 0;
      if (b === 1 && x === 0) n01++;
      if (b === 0 && x === 1) n10++;
    });
    const delta = pairedBootstrap(
      n,
      (idx) => idx.reduce((s, i) => s + (best.correct[i] ?? 0) - (o.correct[i] ?? 0), 0) / idx.length,
    );
    return { name: o.name, n01, n10, p: mcnemarMidP(n01, n10), delta };
  });
  const adjusted = holm(raw.map((r) => r.p));
  const versusBest = raw.map((r, i) => ({ ...r, pHolm: adjusted[i] ?? 1 }));
  const warning =
    n < 100
      ? `Moins de 100 emails (${n}) : verdict fragile, visez 200 à 300 emails pour départager des Profils proches.`
      : undefined;
  const runnerUp = versusBest[0];
  const allShown = versusBest.every((r) => r.pHolm < 0.05 && r.delta.low > 0);
  if (allShown && runnerUp) {
    return {
      kind: "winner",
      best: best.name,
      text: `« ${best.name} » range le mieux : ${pct(acc(best.correct))} d'Actions justes contre ${pct(acc(ranked[1]?.correct ?? []))} pour « ${runnerUp.name} » (écart ${pts(runnerUp.delta.estimate)}, IC 95 % [${pts(runnerUp.delta.low)} ; ${pts(runnerUp.delta.high)}]).`,
      ...(warning ? { warning } : {}),
      versusBest,
    };
  }
  const tied = versusBest.filter((r) => !(r.pHolm < 0.05 && r.delta.low > 0)).map((r) => `« ${r.name} »`);
  return {
    kind: "no-difference",
    best: best.name,
    text: `Pas de différence démontrée entre « ${best.name} » et ${tied.join(", ")} : étiquetez plus d'emails ou relancez avec plusieurs passes.`,
    ...(warning ? { warning } : {}),
    versusBest,
  };
}
