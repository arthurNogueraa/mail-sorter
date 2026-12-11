import {
  buildDecisionRequest,
  type EmailMessage,
  interpretDecision,
  type ModelRef,
  type ProfileContent,
  prepareEmailInput,
} from "@mail-sorter/core";
import type { ProviderClient } from "../providers/provider-client";

export type Attempt = { model: string; error?: string };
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
  | { ok: false; error: string; attempts: Attempt[]; prompt: string };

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
  for (const ref of candidates) {
    const call = await clientFor(ref.providerId).decide(ref.model, request);
    if (!call.ok) {
      attempts.push({ model: ref.model, error: call.error });
      continue;
    }
    const decision = interpretDecision(profile, call.raw);
    if (!decision.ok) {
      attempts.push({ model: ref.model, error: decision.error });
      continue;
    }
    attempts.push({ model: ref.model });
    return { ...decision, modelUsed: ref.model, attempts, latencyMs: call.latencyMs, prompt: request.user };
  }
  return {
    ok: false,
    error: `Aucun modèle n'a produit de décision valide : ${attempts.map((a) => `${a.model} (${a.error})`).join(" ; ")}`,
    attempts,
    prompt: request.user,
  };
}
