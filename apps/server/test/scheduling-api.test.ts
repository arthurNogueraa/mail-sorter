import { afterEach, describe, expect, test } from "bun:test";
import { startSignedInApp, type startTestApp } from "./support/test-app";

let app: ReturnType<typeof startTestApp> | undefined;
afterEach(() => app?.close());

const MAILBOX = {
  name: "B",
  host: "imap.exemple.test",
  port: 993,
  security: "tls",
  username: "u",
  password: "p",
};

describe("API de Planification", () => {
  test("Planification d'une Boîte : */15 par défaut, expression validée, prochain créneau dans le fuseau réglé", async () => {
    app = await startSignedInApp();
    const { json: m } = await app.call("POST", "/api/mailboxes", MAILBOX);
    expect(m.schedule).toBe("*/15 * * * *");
    expect(m.nextRunAt).toBe("2026-12-11T10:15:00.000Z");

    const bad = await app.call("PATCH", `/api/mailboxes/${m.id}`, { schedule: "toutes les 5 minutes" });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain("Planification invalide");

    await app.call("PUT", "/api/settings/general", { timezone: "Europe/Paris" });
    const daily = await app.call("PATCH", `/api/mailboxes/${m.id}`, { schedule: "0 7 * * *" });
    expect(daily.json.nextRunAt).toBe("2026-12-12T06:00:00.000Z");
  });

  test("fuseau horaire : Europe/Paris par défaut, fuseau inconnu refusé", async () => {
    app = await startSignedInApp();
    expect((await app.call("GET", "/api/settings/general")).json).toMatchObject({ timezone: "Europe/Paris" });
    expect((await app.call("PUT", "/api/settings/general", { timezone: "Mars/Olympus" })).status).toBe(400);
    expect(
      (await app.call("PUT", "/api/settings/general", { timezone: "America/Montreal" })).json.timezone,
    ).toBe("America/Montreal");
  });

  test("Pause globale : 1 h, jusqu'à demain 7 h, indéfinie ; reprise ; état consultable", async () => {
    app = await startSignedInApp();
    expect((await app.call("GET", "/api/scheduler")).json).toMatchObject({ paused: false });

    const hour = await app.call("POST", "/api/scheduler/pause", { duration: "1h" });
    expect(hour.json).toMatchObject({ paused: true, pausedUntil: "2026-12-11T11:00:00.000Z" });
    const tomorrow = await app.call("POST", "/api/scheduler/pause", { duration: "tomorrow" });
    expect(tomorrow.json.pausedUntil).toBe("2026-12-12T06:00:00.000Z");
    const forever = await app.call("POST", "/api/scheduler/pause", { duration: "indefinite" });
    expect(forever.json).toMatchObject({ paused: true, pausedUntil: null });
    expect((await app.call("POST", "/api/scheduler/pause", { duration: "1 an" })).status).toBe(400);

    expect((await app.call("POST", "/api/scheduler/resume")).json).toMatchObject({ paused: false });
  });
});
