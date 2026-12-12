// Mise en place commune des tests de Passage : application connectée, faux LLM, Profil, Boîte GreenMail.
import { type CategoryDef, DEFAULT_INPUT_SETTINGS, DEFAULT_STRATEGY } from "@mail-sorter/core";
import { type FakeLlm, startFakeLlm } from "./fake-llm-server";
import type { GreenMail } from "./greenmail";
import { startSignedInApp } from "./test-app";

export const DEFAULT_CATEGORIES: CategoryDef[] = [
  { id: "important", name: "Important", description: "Urgent.", parentId: null, target: { kind: "stay" } },
  { id: "pro", name: "Pro", description: "Travail.", parentId: null },
  { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
  { id: "newsletters", name: "Newsletters", description: "Lettres d'information.", parentId: null },
];

export const decisionReply = (scores: Record<string, number>, justification = "Décision de test.") =>
  JSON.stringify({
    scores: { important: 0, pro: 0, pro_factures: 0, newsletters: 0, ...scores },
    justification,
  });

export type PassageFixture = Awaited<ReturnType<typeof setupPassage>>;

export async function setupPassage(
  gm: GreenMail,
  account: { user: string; password: string },
  opts: {
    reply?: string | ((body: unknown) => string);
    watched?: string[];
    categories?: CategoryDef[];
    /** Délai de réponse du faux modèle, pour observer un Passage en cours. */
    delayMs?: number;
  } = {},
) {
  const fake: FakeLlm = startFakeLlm({
    apiKey: "k",
    delayMs: opts.delayMs,
    reply: opts.reply ?? decisionReply({ pro: 0.7, pro_factures: 0.92 }, "Facture EDF."),
    models: [
      {
        id: "openai/gpt-4.1-mini",
        architecture: { input_modalities: ["text"], output_modalities: ["text"] },
        supported_parameters: ["structured_outputs"],
      },
    ],
  });
  const app = await startSignedInApp();
  const { json: provider } = await app.call("POST", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "k",
  });
  const content = {
    providerId: provider.id,
    model: "openai/gpt-4.1-mini",
    fallback: null,
    temperature: 0,
    input: DEFAULT_INPUT_SETTINGS,
    instructions: "",
    masking: false,
    threshold: 0.6,
    strategy: DEFAULT_STRATEGY,
    categories: opts.categories ?? DEFAULT_CATEGORIES,
  };
  const { json: profile } = await app.call("POST", "/api/profiles", { name: "Perso", content });
  const settings = {
    host: gm.host,
    port: gm.imapsPort,
    security: "tls",
    username: account.user,
    password: account.password,
  };
  const probe = await app.call("POST", "/api/mailboxes/test", settings);
  const { json: mailbox } = await app.call("POST", "/api/mailboxes", {
    ...settings,
    name: account.user,
    pinnedFingerprint: probe.json.fingerprint,
    watchedFolders: opts.watched ?? ["INBOX"],
  });
  await app.call("PATCH", `/api/mailboxes/${mailbox.id}`, { profileId: profile.id });
  return {
    app,
    fake,
    mailbox,
    profile,
    content,
    close() {
      app.close();
      fake.stop();
    },
  };
}
