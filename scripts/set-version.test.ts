import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Le script agit sur le dépôt qui le contient : on le copie dans un faux dépôt avec des fichiers témoins.
function fakeRepo(versions: { server: string; tauri: string; cargo: string }): string {
  const root = mkdtempSync(join(tmpdir(), "set-version-"));
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  write("apps/server/package.json", `{\n  "name": "server",\n  "version": "${versions.server}"\n}\n`);
  write(
    "apps/desktop/src-tauri/tauri.conf.json",
    `{\n  "version": "${versions.tauri}",\n  "endpoints": ["https://github.com/VOTRE-COMPTE/mail-sorter/latest.json"]\n}\n`,
  );
  write("apps/desktop/src-tauri/Cargo.toml", `[package]\nname = "x"\nversion = "${versions.cargo}"\n`);
  write("apps/server/src/build-info.ts", "export const RELEASE_REPOSITORY: string | null = null;\n");
  mkdirSync(join(root, "scripts"));
  copyFileSync(join(import.meta.dir, "set-version.ts"), join(root, "scripts/set-version.ts"));
  return root;
}

function run(root: string, ...args: string[]) {
  return Bun.spawnSync(["bun", join(root, "scripts/set-version.ts"), ...args], { stderr: "pipe" });
}

test("une version déjà en place dans un fichier n'est pas une erreur", () => {
  const root = fakeRepo({ server: "0.0.0", tauri: "0.1.0", cargo: "0.1.0" });
  const result = run(root, "0.1.0", "moi/mail-sorter");
  expect(result.stderr.toString()).toBe("");
  expect(result.exitCode).toBe(0);
  expect(readFileSync(join(root, "apps/server/package.json"), "utf8")).toContain('"version": "0.1.0"');
  expect(readFileSync(join(root, "apps/desktop/src-tauri/tauri.conf.json"), "utf8")).toContain(
    "https://github.com/moi/mail-sorter/latest.json",
  );
  expect(readFileSync(join(root, "apps/server/src/build-info.ts"), "utf8")).toContain('= "moi/mail-sorter";');
});

test("un champ version absent reste une erreur", () => {
  const root = fakeRepo({ server: "0.0.0", tauri: "0.1.0", cargo: "0.1.0" });
  writeFileSync(join(root, "apps/desktop/src-tauri/Cargo.toml"), '[package]\nname = "x"\n');
  const result = run(root, "0.2.0");
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain("Cargo.toml");
});
