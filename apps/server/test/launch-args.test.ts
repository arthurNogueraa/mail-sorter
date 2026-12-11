import { describe, expect, test } from "bun:test";
import { parseLaunchArgs } from "../src/launch-args";

describe("arguments de lancement", () => {
  test("refuse de démarrer sans --data-dir", () => {
    const result = parseLaunchArgs([]);
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect(result.message).toContain("--data-dir");
  });

  test("avec --data-dir seul, écoute par défaut sur 127.0.0.1:4810", () => {
    expect(parseLaunchArgs(["--data-dir", "/srv/mail-sorter"])).toEqual({
      kind: "run",
      dataDir: "/srv/mail-sorter",
      host: "127.0.0.1",
      port: 4810,
      checkOnly: false,
      logFormat: "text",
      desktop: false,
    });
  });

  test("--host et --port remplacent les valeurs par défaut", () => {
    expect(parseLaunchArgs(["--data-dir", "/data", "--host", "0.0.0.0", "--port", "8080"])).toEqual({
      kind: "run",
      dataDir: "/data",
      host: "0.0.0.0",
      port: 8080,
      checkOnly: false,
      logFormat: "text",
      desktop: false,
    });
  });

  test("--check-only demande d'ouvrir et migrer la base puis de s'arrêter", () => {
    const result = parseLaunchArgs(["--data-dir", "/data", "--check-only"]);
    expect(result.kind === "run" && result.checkOnly).toBe(true);
  });

  test("la sous-commande restore-before-upgrade exige --data-dir", () => {
    expect(parseLaunchArgs(["restore-before-upgrade", "--data-dir", "/data"])).toEqual({
      kind: "restore-before-upgrade",
      dataDir: "/data",
    });
    expect(parseLaunchArgs(["restore-before-upgrade"]).kind).toBe("error");
  });

  test("la commande de dev providers reconnaît list, models et test", () => {
    expect(parseLaunchArgs(["providers", "list", "--data-dir", "/d"])).toEqual({
      kind: "providers",
      dataDir: "/d",
      action: { name: "list" },
    });
    expect(parseLaunchArgs(["providers", "models", "3", "--data-dir", "/d"])).toEqual({
      kind: "providers",
      dataDir: "/d",
      action: { name: "models", providerId: 3 },
    });
    expect(parseLaunchArgs(["providers", "test", "3", "llama3.1:8b", "--data-dir", "/d"])).toEqual({
      kind: "providers",
      dataDir: "/d",
      action: { name: "test", providerId: 3, model: "llama3.1:8b" },
    });
    expect(parseLaunchArgs(["providers", "test", "3", "--data-dir", "/d"]).kind).toBe("error");
    expect(parseLaunchArgs(["providers", "rien", "--data-dir", "/d"]).kind).toBe("error");
  });

  test("la commande de dev mailboxes reconnaît list et test", () => {
    expect(parseLaunchArgs(["mailboxes", "list", "--data-dir", "/d"])).toEqual({
      kind: "mailboxes",
      dataDir: "/d",
      action: { name: "list" },
    });
    expect(parseLaunchArgs(["mailboxes", "test", "2", "--data-dir", "/d"])).toEqual({
      kind: "mailboxes",
      dataDir: "/d",
      action: { name: "test", mailboxId: 2 },
    });
    expect(parseLaunchArgs(["mailboxes", "test", "--data-dir", "/d"]).kind).toBe("error");
    expect(parseLaunchArgs(["mailboxes", "activate", "3", "--data-dir", "/d"])).toEqual({
      kind: "mailboxes",
      dataDir: "/d",
      action: { name: "activate", mailboxId: 3 },
    });
    expect(parseLaunchArgs(["mailboxes", "passage", "3", "--data-dir", "/d"])).toEqual({
      kind: "mailboxes",
      dataDir: "/d",
      action: { name: "passage", mailboxId: 3 },
    });
  });

  test("la sous-commande reset-admin exige --data-dir", () => {
    expect(parseLaunchArgs(["reset-admin", "--data-dir", "/d"])).toEqual({
      kind: "reset-admin",
      dataDir: "/d",
    });
    expect(parseLaunchArgs(["reset-admin"]).kind).toBe("error");
  });

  test("la commande de dev classify exige --profile et --eml", () => {
    expect(
      parseLaunchArgs(["classify", "--profile", "2", "--eml", "/tmp/a.eml", "--data-dir", "/d"]),
    ).toEqual({
      kind: "classify",
      dataDir: "/d",
      profileId: 2,
      emlPath: "/tmp/a.eml",
    });
    expect(parseLaunchArgs(["classify", "--eml", "/tmp/a.eml", "--data-dir", "/d"]).kind).toBe("error");
    expect(parseLaunchArgs(["classify", "--profile", "2", "--data-dir", "/d"]).kind).toBe("error");
  });

  test("--help renvoie une aide qui documente chaque argument, même sans --data-dir", () => {
    const result = parseLaunchArgs(["--help"]);
    expect(result.kind).toBe("help");
    if (result.kind === "help") {
      for (const flag of [
        "--data-dir",
        "--host",
        "--port",
        "--check-only",
        "restore-before-upgrade",
        "--help",
      ])
        expect(result.text).toContain(flag);
    }
  });

  test.each(["abc", "0", "70000", "80.5"])("refuse le port invalide %p", (port) => {
    const result = parseLaunchArgs(["--data-dir", "/data", "--port", port]);
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect(result.message).toContain("--port");
  });
});

test("--log-format json ou text (texte par défaut)", () => {
  expect(parseLaunchArgs(["--data-dir", "/d"])).toMatchObject({ kind: "run", logFormat: "text" });
  expect(parseLaunchArgs(["--data-dir", "/d", "--log-format", "json"])).toMatchObject({
    kind: "run",
    logFormat: "json",
  });
  expect(parseLaunchArgs(["--data-dir", "/d", "--log-format", "xml"])).toMatchObject({ kind: "error" });
});

test("app installée : --session-token-stdin (le jeton arrive par l'entrée standard, jamais dans la ligne de commande)", () => {
  expect(parseLaunchArgs(["--data-dir", "/d", "--session-token-stdin"])).toMatchObject({
    kind: "run",
    desktop: true,
  });
});

test("healthcheck : sans --data-dir, port par défaut 4810 ou --port", () => {
  expect(parseLaunchArgs(["healthcheck"])).toEqual({ kind: "healthcheck", port: 4810 });
  expect(parseLaunchArgs(["healthcheck", "--port", "8080"])).toEqual({ kind: "healthcheck", port: 8080 });
});
