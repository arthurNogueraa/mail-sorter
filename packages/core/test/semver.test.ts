import { expect, test } from "bun:test";
import { isNewerVersion } from "../src/semver";

test("compare les versions SemVer (majeure, mineure, correctif)", () => {
  expect(isNewerVersion("1.2.4", "1.2.3")).toBe(true);
  expect(isNewerVersion("1.10.0", "1.9.9")).toBe(true);
  expect(isNewerVersion("2.0.0", "1.99.99")).toBe(true);
  expect(isNewerVersion("1.2.3", "1.2.3")).toBe(false);
  expect(isNewerVersion("1.2.2", "1.2.3")).toBe(false);
});

test("préversions : jamais proposées à une version stable ; une version stable remplace sa préversion", () => {
  expect(isNewerVersion("1.3.0-beta.1", "1.2.3")).toBe(false);
  expect(isNewerVersion("1.3.0", "1.3.0-rc.2")).toBe(true);
});

test("préfixe « v » accepté, version illisible ignorée", () => {
  expect(isNewerVersion("v1.0.1", "1.0.0")).toBe(true);
  expect(isNewerVersion("pas-une-version", "1.0.0")).toBe(false);
  expect(isNewerVersion("1.0.1", "0.0.0-dev")).toBe(true);
});
