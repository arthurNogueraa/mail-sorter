import { expect, test } from "bun:test";
import { Logger } from "../src/logger";

const capture = (format: "text" | "json", level: "debug" | "info" | "warn" | "error" = "info") => {
  const lines: string[] = [];
  const logger = new Logger({
    format,
    level: () => level,
    write: (l) => lines.push(l),
    now: () => Date.parse("2026-12-11T10:00:00Z"),
  });
  return { lines, logger };
};

test("texte lisible : date, niveau, message, champs", () => {
  const { lines, logger } = capture("text");
  logger.info("Passage terminé", { mailboxId: 3, decided: 2 });
  expect(lines).toEqual(["2026-12-11T10:00:00.000Z INFO  Passage terminé mailboxId=3 decided=2"]);
});

test("JSON : une ligne par entrée", () => {
  const { lines, logger } = capture("json");
  logger.warn("Webhook injoignable", { status: 502 });
  expect(JSON.parse(lines[0] ?? "")).toEqual({
    time: "2026-12-11T10:00:00.000Z",
    level: "warn",
    msg: "Webhook injoignable",
    status: 502,
  });
});

test("niveau réglable : les entrées en dessous sont ignorées", () => {
  const { lines, logger } = capture("text", "warn");
  logger.debug("détail");
  logger.info("info");
  logger.error("grave");
  expect(lines).toHaveLength(1);
});

test("jamais de secret ni de contenu d'email, même passé par erreur", () => {
  const { lines, logger } = capture("json");
  logger.info("test", {
    password: "p",
    apiKey: "k",
    webhookUrl: "https://hooks.example/secret",
    subject: "Votre facture",
    body: "texte",
    authorization: "Bearer x",
    mailboxId: 1,
  });
  const entry = JSON.parse(lines[0] ?? "");
  for (const k of ["password", "apiKey", "webhookUrl", "subject", "body", "authorization"])
    expect(entry[k]).toBe("[masqué]");
  expect(entry.mailboxId).toBe(1);
});
