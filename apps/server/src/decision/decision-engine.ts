import {
  buildDecisionRequest,
  type EmailMessage,
  explainScores,
  interpretDecision,
  type ModelRef,
  type ProfileContent,
  prepareEmailInput,
  type Usage,
} from "@mail-sorter/core";
import type { ProviderClient } from "../providers/provider-client";

/** Un essai (modèle principal ou de repli) ; `usage` : consommation annoncée, pour chiffrer le coût. */
export type Attempt = { model: string; providerId?: number; error?: string; usage?: Usage };
export type EngineResult =
  | {
      ok: true;
      scores: Record<string, number>;
      justification: string;
      retained: string[];
      modelUsed: string;
      attempts: Attempt[];
      latencyMs: number;
      /** Message envoyé au modèle (déjà masqué si l'option est active). */
      prompt: string;
    }
  | {
      ok: false;
      error: string;
      attempts: Attempt[];
      prompt: string;
      /** Tous les essais ont échoué pour une raison passagère (surcharge, réseau) : réessayer plus tard. */
      transient: boolean;
      retryAfterMs?: number;
    };

export type DecideInput = {
  profile: ProfileContent;
  email: EmailMessage;
  clientFor: (providerId: number) => ProviderClient;
};

/** Classe un email avec un Profil : modèle principal, puis modèle de repli si le premier échoue. */
export async function decideEmail({ profile, email, clientFor }: DecideInput): Promise<EngineResult> {
  const request = buildDecisionRequest(profile, prepareEmailInput(email, profile.input));
  const candidates: ModelRef[] = [profile, ...(profile.fallback ? [profile.fallback] : [])];
  const attempts: Attempt[] = [];
  let transient = true;
  let retryAfterMs: number | undefined;
  for (const ref of candidates) {
    const call = await clientFor(ref.providerId).decide(ref.model, request);
    if (!call.ok) {
      attempts.push({ model: ref.model, error: call.error });
      if (!call.transient) transient = false;
      if (call.retryAfterMs !== undefined) retryAfterMs = Math.max(retryAfterMs ?? 0, call.retryAfterMs);
      continue;
    }
    const decision = interpretDecision(profile, call.raw);
    if (!decision.ok) {
      attempts.push({
        model: ref.model,
        providerId: ref.providerId,
        error: decision.error,
        ...(call.usage ? { usage: call.usage } : {}),
      });
      transient = false;
      continue;
    }
    attempts.push({
      model: ref.model,
      providerId: ref.providerId,
      ...(call.usage ? { usage: call.usage } : {}),
    });
    // Modèles de décision : pas d'explication écrite ; l'application en rédige une à partir des scores.
    const justification =
      decision.justification || explainScores(profile, decision.scores, decision.retained);
    return {
      ...decision,
      justification,
      modelUsed: ref.model,
      attempts,
      latencyMs: call.latencyMs,
      prompt: request.user,
    };
  }
  return {
    ok: false,
    error: `Aucun modèle n'a produit de décision valide : ${attempts.map((a) => `${a.model} (${a.error})`).join(" ; ")}`,
    attempts,
    prompt: request.user,
    transient,
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
  };
}
