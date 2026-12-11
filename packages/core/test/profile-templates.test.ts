import { expect, test } from "bun:test";
import { DEFAULT_INPUT_SETTINGS } from "../src/email-input";
import { parseProfileContent } from "../src/profile";
import { PROFILE_TEMPLATES, profileFromTemplate } from "../src/profile-templates";

test("quatre modèles : Personnel, Professionnel, Indépendant / mixte, Vide", () => {
  expect(PROFILE_TEMPLATES.map((t) => [t.id, t.name])).toEqual([
    ["personnel", "Personnel"],
    ["professionnel", "Professionnel"],
    ["independant", "Indépendant / mixte"],
    ["vide", "Vide"],
  ]);
});

test("chaque modèle donne un Profil valide, avec le modèle de décision choisi et des réglages prudents", () => {
  for (const t of PROFILE_TEMPLATES) {
    const content = profileFromTemplate(t.id, { providerId: 4, model: "openai/gpt-4.1-mini" });
    const parsed = parseProfileContent(content);
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
    expect(content).toMatchObject({
      providerId: 4,
      model: "openai/gpt-4.1-mini",
      masking: true,
      input: DEFAULT_INPUT_SETTINGS,
    });
    // « Important » reste toujours en place : le tri ne cache jamais un email urgent.
    expect(content.categories.find((c) => c.id === "important")?.target).toEqual({ kind: "stay" });
  }
});

test("les modèles non vides ont des sous-Catégories ; le Vide n'a que « Important »", () => {
  const nested = (id: string) =>
    profileFromTemplate(id, { providerId: 1, model: "m" }).categories.some((c) => c.parentId);
  expect(nested("personnel")).toBe(true);
  expect(nested("professionnel")).toBe(true);
  expect(nested("independant")).toBe(true);
  expect(profileFromTemplate("vide", { providerId: 1, model: "m" }).categories.map((c) => c.id)).toEqual([
    "important",
  ]);
});

test("modèle inconnu refusé", () => {
  expect(() => profileFromTemplate("inconnu", { providerId: 1, model: "m" })).toThrow();
});
