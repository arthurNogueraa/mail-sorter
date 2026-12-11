import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_INPUT_SETTINGS } from "../src/email-input";
import { DEFAULT_STRATEGY, type ProfileContent } from "../src/profile";
import {
  PROFILE_FORMAT_VERSION,
  profileContentFromExport,
  profileExportJsonSchema,
  readProfileExport,
  toProfileExport,
} from "../src/profile-export";

const CONTENT: ProfileContent = {
  providerId: 3,
  model: "openai/gpt-4.1-mini",
  fallback: { providerId: 4, model: "claude-haiku" },
  temperature: 0,
  input: DEFAULT_INPUT_SETTINGS,
  instructions: "Les emails de mon comptable sont importants.",
  masking: true,
  threshold: 0.6,
  strategy: { ...DEFAULT_STRATEGY, domainAliases: { "edf.com": "edf.fr" } },
  categories: [
    { id: "important", name: "Important", description: "Urgent.", parentId: null, target: { kind: "stay" } },
    { id: "pro", name: "Pro", description: "Travail.", parentId: null, threshold: 0.7 },
    {
      id: "pro_factures",
      name: "Factures",
      description: "Factures.",
      parentId: "pro",
      target: { kind: "template", template: "Compta/{annee}" },
    },
  ],
};
const PROVIDERS: Record<number, { name: string; type: "openai-compatible" | "anthropic" }> = {
  3: { name: "OpenRouter", type: "openai-compatible" },
  4: { name: "Claude", type: "anthropic" },
};
const exportOf = (opts: Partial<Parameters<typeof toProfileExport>[1]> = {}) =>
  toProfileExport(CONTENT, {
    name: "Perso",
    versionNumber: 5,
    providerOf: (id) => PROVIDERS[id] ?? { name: "?", type: "openai-compatible" },
    exportedAt: "2026-12-11T10:00:00.000Z",
    ...opts,
  });

test("export : format versionné, Fournisseurs par nom et type, aucun identifiant local ni secret", () => {
  const doc = exportOf();
  expect(doc).toMatchObject({
    formatVersion: PROFILE_FORMAT_VERSION,
    kind: "mail-sorter-profile",
    name: "Perso",
    sourceVersion: 5,
    provider: { name: "OpenRouter", type: "openai-compatible" },
    model: "openai/gpt-4.1-mini",
    fallback: { provider: { name: "Claude", type: "anthropic" }, model: "claude-haiku" },
    pinnedExamples: { count: 0 },
  });
  const text = JSON.stringify(doc);
  expect(text).not.toContain("providerId");
  expect(text).not.toMatch(/apiKey|password|secret/i);
});

test("aller-retour : export → import redonne exactement le même contenu", () => {
  const read = readProfileExport(JSON.parse(JSON.stringify(exportOf())));
  if (!read.ok) throw new Error(read.error);
  expect(profileContentFromExport(read.doc, { providerId: 3, fallbackProviderId: 4 })).toEqual(CONTENT);
});

test("exemples épinglés : exclus par défaut (seul le nombre), inclus sur demande et masqués si le Profil masque", () => {
  const pinnedExamples = [
    {
      email: {
        from: "Jean Dupont <jean.dupont@acme.io>",
        subject: "Facture",
        date: "2026-12-01",
        text: "Appelez le 06 12 34 56 78",
      },
      labels: ["pro_factures"],
    },
  ];
  const withPins = (includeExamples: boolean) =>
    toProfileExport(
      { ...CONTENT, pinnedExamples },
      {
        name: "Perso",
        versionNumber: 5,
        providerOf: (id) => PROVIDERS[id] ?? { name: "?", type: "openai-compatible" },
        exportedAt: "2026-12-11T10:00:00.000Z",
        includeExamples,
      },
    );
  expect(withPins(false).pinnedExamples).toEqual({ count: 1 });
  const included = withPins(true).pinnedExamples;
  expect(included.count).toBe(1);
  expect(included.items?.[0]?.labels).toEqual(["pro_factures"]);
  expect(JSON.stringify(included.items)).not.toContain("06 12 34 56 78");
  expect(JSON.stringify(included.items)).not.toContain("jean.dupont@");
});

test("format plus récent refusé avec un message clair ; pas un export mail-sorter refusé", () => {
  const newer = { ...exportOf(), formatVersion: PROFILE_FORMAT_VERSION + 1 };
  expect(readProfileExport(newer)).toEqual({
    ok: false,
    error: expect.stringContaining("mettez l'application à jour"),
  });
  expect(readProfileExport({ hello: "world" })).toMatchObject({ ok: false });
  expect(readProfileExport({ ...exportOf(), categories: "x" })).toMatchObject({ ok: false });
});

test("formats plus anciens migrés pas à pas jusqu'au format courant", () => {
  const v0 = { ...exportOf(), formatVersion: 0, consignes: "ancien nom", instructions: undefined };
  const migrations = {
    0: (d: Record<string, unknown>) => {
      const { consignes, ...rest } = d;
      return { ...rest, instructions: consignes, formatVersion: 1 };
    },
  };
  const read = readProfileExport(JSON.parse(JSON.stringify(v0)), migrations);
  expect(read.ok && read.doc.instructions).toBe("ancien nom");
});

test("le JSON Schema publié dans le dépôt est à jour", () => {
  const published = JSON.parse(
    readFileSync(join(import.meta.dir, "../../../docs/schemas/profile-export.v1.schema.json"), "utf8"),
  );
  expect(published).toEqual(profileExportJsonSchema());
});

test("exemples inclus : réimportés comme Exemples épinglés", () => {
  const pinnedExamples = [
    { sourceId: 3, email: { from: "a@b.fr", subject: "s", date: "d", text: "t" }, labels: ["pro"] },
  ];
  const doc = toProfileExport(
    { ...CONTENT, masking: false, pinnedExamples },
    {
      name: "Perso",
      versionNumber: 1,
      providerOf: (id) => PROVIDERS[id] ?? { name: "?", type: "openai-compatible" },
      exportedAt: "x",
      includeExamples: true,
    },
  );
  const content = profileContentFromExport(doc, { providerId: 3 });
  expect(content.pinnedExamples).toEqual([
    { sourceId: null, email: pinnedExamples[0]?.email, labels: ["pro"] },
  ]);
});
