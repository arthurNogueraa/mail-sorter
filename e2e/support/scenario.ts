// Mise en place commune des parcours navigateur : Fournisseur (faux LLM), Profil, Boîte GreenMail reliée.
import type { Page } from "@playwright/test";
import type { RunningApp } from "../binary-fixture";
import type { FakeLlmE2E } from "./fake-llm";
import { GM_USER, type GreenMailE2E } from "./greenmail";

export const INPUT_DEFAULTS = {
  sender: true,
  recipients: true,
  subject: true,
  date: true,
  body: true,
  attachments: false,
  listHeaders: false,
  bodyMaxChars: 2000,
};

export async function prepareMailbox(
  page: Page,
  app: RunningApp,
  gm: GreenMailE2E,
  fake: FakeLlmE2E,
  opts: { simulation?: boolean } = {},
) {
  // Une réponse 202 annonce une tâche de fond (« Trier maintenant »…) : on attend sa fin et on renvoie son
  // résultat, comme le fait l'interface.
  const api = async (method: "post" | "patch", path: string, data?: unknown) => {
    const r = await page.request[method](`${app.baseURL}${path}`, data ? { data } : undefined);
    const body = await r.json();
    if (r.status() !== 202 || !body?.id) return body;
    for (;;) {
      const t = await (await page.request.get(`${app.baseURL}/api/tasks/${body.id}`)).json();
      if (t.status !== "running") return t.httpStatus === 200 ? t.result : { error: t.error };
      await new Promise((res) => setTimeout(res, 50));
    }
  };
  const provider = await api("post", "/api/providers", {
    name: "OR",
    kind: "openai-compatible",
    baseUrl: `${fake.url}/v1`,
    apiKey: "sk-or-test",
  });
  const profile = await api("post", "/api/profiles", {
    name: "Tri",
    content: {
      providerId: provider.id,
      model: "openai/gpt-4.1-mini",
      fallback: null,
      temperature: 0,
      input: INPUT_DEFAULTS,
      instructions: "",
      masking: false,
      threshold: 0.6,
      strategy: { defaultTemplate: "{categorie}/{domaine}", fallbackFolder: null, domainAliases: {} },
      categories: [
        { id: "pro", name: "Pro", description: "Travail.", parentId: null },
        { id: "pro_factures", name: "Factures", description: "Factures.", parentId: "pro" },
      ],
    },
  });
  const settings = {
    host: gm.host,
    port: gm.imapsPort,
    security: "tls",
    username: GM_USER.user,
    password: GM_USER.password,
  };
  const probe = await api("post", "/api/mailboxes/test", settings);
  const mailbox = await api("post", "/api/mailboxes", {
    ...settings,
    name: "Perso",
    pinnedFingerprint: probe.fingerprint,
  });
  await api("patch", `/api/mailboxes/${mailbox.id}`, {
    profileId: profile.id,
    simulation: opts.simulation ?? true,
  });
  await api("post", `/api/mailboxes/${mailbox.id}/activate`);
  return { api, mailbox, profile, provider };
}

export const DECISION_MODELS = [
  {
    id: "openai/gpt-4.1-mini",
    architecture: { input_modalities: ["text"], output_modalities: ["text"] },
    supported_parameters: ["structured_outputs"],
  },
];
