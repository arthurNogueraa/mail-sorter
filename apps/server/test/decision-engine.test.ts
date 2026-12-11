import { afterEach, describe, expect, test } from "bun:test";
import {
  DEFAULT_INPUT_SETTINGS,
  DEFAULT_STRATEGY,
  type EmailMessage,
  type ProfileContent,
} from "@mail-sorter/core";
import { decideEmail } from "../src/decision/decision-engine";
import { createProviderClient } from "../src/providers/provider-client";
import { type FakeLlm, startFakeLlm } from "./support/fake-llm-server";

const fakes: FakeLlm[] = [];
const fake = (opts: Parameters<typeof startFakeLlm>[0]) => {
  const f = startFakeLlm(opts);
  fakes.push(f);
  return f;
};
afterEach(() => {
  for (const f of fakes.splice(0)) f.stop();
});

const PROFILE: ProfileContent = {
  providerId: 1,
  model: "principal",
  fallback: null,
  temperature: 0.2,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "",
  masking: false,
  threshold: 0.6,
  strategy: DEFAULT_STRATEGY,
  categories: [
    { id: "pro", name: "Pro", description: "Travail.", parentId: null },
    { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
    { id: "newsletters", name: "Newsletters", description: "Lettres d'information.", parentId: null },
  ],
};
const EMAIL: EmailMessage = {
  from: { name: "EDF", address: "factures@edf.fr" },
  to: [{ address: "moi@exemple.test" }],
  cc: [],
  subject: "Votre facture",
  date: "2026-12-10T08:00:00Z",
  text: "Votre facture de 84,20 € est disponible.",
  attachments: [],
  headers: {},
};
const VALID = JSON.stringify({
  scores: { pro: 0.7, pro_factures: 0.92, newsletters: 0.05 },
  justification: "Facture EDF.",
});

describe("moteur de décision", () => {
  test("OpenAI-compatible : schéma strict, prompt système et température envoyés ; Catégories retenues", async () => {
    const f = fake({ reply: VALID });
    const client = createProviderClient({ kind: "openai-compatible", baseUrl: `${f.url}/v1`, apiKey: "k" });
    const r = await decideEmail({ profile: PROFILE, email: EMAIL, clientFor: () => client });
    expect(r).toMatchObject({
      ok: true,
      retained: ["pro_factures"],
      modelUsed: "principal",
      justification: "Facture EDF.",
    });
    const sent = f.requests.at(-1)?.body as {
      temperature: number;
      messages: { role: string; content: string }[];
      response_format: { type: string; json_schema: { strict: boolean } };
    };
    expect(sent.temperature).toBe(0.2);
    expect(sent.response_format.type).toBe("json_schema");
    expect(sent.response_format.json_schema.strict).toBe(true);
    expect(sent.messages[0]?.role).toBe("system");
    expect(sent.messages[1]?.content).toContain("Votre facture de 84,20 €");
  });

  test("Anthropic : décision par appel d'outil forcé", async () => {
    const f = fake({ toolInput: JSON.parse(VALID) });
    const client = createProviderClient({ kind: "anthropic", baseUrl: f.url, apiKey: "k" });
    const r = await decideEmail({ profile: PROFILE, email: EMAIL, clientFor: () => client });
    expect(r).toMatchObject({ ok: true, retained: ["pro_factures"] });
    const sent = f.requests.at(-1)?.body as { tool_choice: { type: string; name: string }; system: string };
    expect(sent.tool_choice).toEqual({ type: "tool", name: "decision" });
    expect(sent.system).toContain("Pro > Factures");
  });

  test("réponse invalide du modèle principal : bascule sur le modèle de repli (autre Fournisseur)", async () => {
    const bad = fake({ reply: "Je pense que c'est une facture." });
    const good = fake({ reply: VALID });
    const clients = {
      1: createProviderClient({ kind: "openai-compatible", baseUrl: `${bad.url}/v1`, apiKey: "k" }),
      2: createProviderClient({ kind: "openai-compatible", baseUrl: `${good.url}/v1`, apiKey: "k" }),
    } as const;
    const r = await decideEmail({
      profile: { ...PROFILE, fallback: { providerId: 2, model: "repli" } },
      email: EMAIL,
      clientFor: (id) => clients[id as 1 | 2],
    });
    expect(r).toMatchObject({ ok: true, modelUsed: "repli", retained: ["pro_factures"] });
    if (r.ok)
      expect(r.attempts).toMatchObject([
        { model: "principal", providerId: 1, error: "Réponse du modèle non conforme au schéma de décision." },
        { model: "repli", providerId: 2, usage: { inputTokens: 5, outputTokens: 1 } },
      ]);
  });

  test("principal et repli en échec : erreur claire, avec le détail de chaque essai", async () => {
    const down = fake({ status: 500 });
    const client = createProviderClient({
      kind: "openai-compatible",
      baseUrl: `${down.url}/v1`,
      apiKey: "k",
    });
    const r = await decideEmail({
      profile: { ...PROFILE, fallback: { providerId: 1, model: "repli" } },
      email: EMAIL,
      clientFor: () => client,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.attempts.map((a) => a.model)).toEqual(["principal", "repli"]);
      expect(r.error).toContain("500");
    }
  });
});
