import { expect, test } from "bun:test";
import { buildLatestJson } from "./latest-json";

test("une entrée par plateforme signée, avec l'adresse de téléchargement de la Release", () => {
  const files = new Map<string, string | null>([
    ["mail-sorter_1.3.0_aarch64.app.tar.gz", "SIG-MAC-ARM\n"],
    ["mail-sorter_1.3.0_x64.app.tar.gz", "SIG-MAC-X64"],
    ["mail-sorter_1.3.0_x64-setup.exe", "SIG-WIN"],
    ["mail-sorter_1.3.0_amd64.AppImage", "SIG-LINUX"],
    ["mail-sorter_1.3.0_aarch64.dmg", null],
    ["mail-sorter_1.3.0_arm64-setup.exe", null],
  ]);
  const latest = buildLatestJson(files, {
    version: "1.3.0",
    repository: "acme/mail-sorter",
    tag: "v1.3.0",
    pubDate: "2026-12-11T10:00:00Z",
  });
  expect(Object.keys(latest.platforms).sort()).toEqual([
    "darwin-aarch64",
    "darwin-x86_64",
    "linux-x86_64",
    "windows-x86_64",
  ]);
  expect(latest.platforms["darwin-aarch64"]).toEqual({
    signature: "SIG-MAC-ARM",
    url: "https://github.com/acme/mail-sorter/releases/download/v1.3.0/mail-sorter_1.3.0_aarch64.app.tar.gz",
  });
  expect(latest).toMatchObject({ version: "1.3.0", pub_date: "2026-12-11T10:00:00Z" });
});

test("un paquet sans signature n'est jamais proposé", () => {
  const latest = buildLatestJson(new Map([["mail-sorter_1.3.0_x64-setup.exe", null]]), {
    version: "1.3.0",
    repository: "acme/mail-sorter",
    tag: "v1.3.0",
    pubDate: "x",
  });
  expect(latest.platforms).toEqual({});
});
