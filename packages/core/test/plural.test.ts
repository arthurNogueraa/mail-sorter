import { expect, test } from "bun:test";
import { count } from "../src/plural";

test("accorde le nom au nombre, 0 et 1 au singulier comme en français", () => {
  expect(count(0, "email rangé", "emails rangés")).toBe("0 email rangé");
  expect(count(1, "email rangé", "emails rangés")).toBe("1 email rangé");
  expect(count(2, "email rangé", "emails rangés")).toBe("2 emails rangés");
});

test("sépare les milliers à la française", () => {
  expect(count(1284, "email", "emails")).toBe("1 284 emails");
});
