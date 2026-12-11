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
    });
  });

  test("--host et --port remplacent les valeurs par défaut", () => {
    expect(parseLaunchArgs(["--data-dir", "/data", "--host", "0.0.0.0", "--port", "8080"])).toEqual({
      kind: "run",
      dataDir: "/data",
      host: "0.0.0.0",
      port: 8080,
    });
  });

  test("--help renvoie une aide qui documente chaque argument, même sans --data-dir", () => {
    const result = parseLaunchArgs(["--help"]);
    expect(result.kind).toBe("help");
    if (result.kind === "help") {
      for (const flag of ["--data-dir", "--host", "--port", "--help"]) expect(result.text).toContain(flag);
    }
  });

  test.each(["abc", "0", "70000", "80.5"])("refuse le port invalide %p", (port) => {
    const result = parseLaunchArgs(["--data-dir", "/data", "--port", port]);
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect(result.message).toContain("--port");
  });
});
