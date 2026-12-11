import { expect, test } from "bun:test";
import { validateProfile } from "../src/profile";
import { PROFILE } from "./fixtures";

test("un Exemple épinglé ne peut viser qu'une Catégorie du Profil", () => {
  const p = {
    ...PROFILE,
    pinnedExamples: [{ email: { from: "a", subject: "b", date: "c", text: "d" }, labels: ["inconnue"] }],
  };
  expect(validateProfile(p).join(" ")).toContain("Exemple épinglé 1 : Catégorie inconnue « inconnue »");
});
