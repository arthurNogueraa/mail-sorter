import { describe, expect, test } from "bun:test";
import { missedSlot, nextSlot, pauseUntil, validateCron } from "../src/schedule";

const TZ = "Europe/Paris";
const at = (iso: string) => new Date(iso);

describe("calcul des créneaux de Planification", () => {
  test("valide une expression cron, refuse une expression invalide avec un message", () => {
    expect(validateCron("*/15 * * * *")).toBeNull();
    expect(validateCron("0 7 * * 1-5")).toBeNull();
    expect(validateCron("toutes les 5 minutes")).toContain("invalide");
  });

  test("prochain créneau après un instant, dans le fuseau réglé", () => {
    expect(nextSlot("*/15 * * * *", at("2026-12-11T10:07:00Z"), TZ)?.toISOString()).toBe(
      "2026-12-11T10:15:00.000Z",
    );
    // 7 h à Paris en hiver = 6 h UTC.
    expect(nextSlot("0 7 * * *", at("2026-12-11T10:00:00Z"), TZ)?.toISOString()).toBe(
      "2026-12-12T06:00:00.000Z",
    );
  });

  test("détecte un créneau manqué entre le dernier Passage et maintenant", () => {
    const cron = "*/15 * * * *";
    expect(missedSlot(cron, at("2026-12-11T10:00:00Z"), at("2026-12-11T10:14:59Z"), TZ)).toBe(false);
    expect(missedSlot(cron, at("2026-12-11T10:00:00Z"), at("2026-12-11T10:15:00Z"), TZ)).toBe(true);
    expect(missedSlot(cron, at("2026-12-11T10:00:00Z"), at("2026-12-11T18:00:00Z"), TZ)).toBe(true);
    expect(missedSlot(cron, null, at("2026-12-11T18:00:00Z"), TZ)).toBe(false);
  });

  test("fin de pause : 1 h, demain 7 h (heure locale), ou indéfinie", () => {
    const now = at("2026-12-11T22:30:00Z"); // 23 h 30 à Paris
    expect(pauseUntil("1h", now, TZ)?.toISOString()).toBe("2026-12-11T23:30:00.000Z");
    expect(pauseUntil("tomorrow", now, TZ)?.toISOString()).toBe("2026-12-12T06:00:00.000Z");
    expect(pauseUntil("tomorrow", at("2026-12-12T03:00:00Z"), TZ)?.toISOString()).toBe(
      "2026-12-13T06:00:00.000Z",
    );
    expect(pauseUntil("indefinite", now, TZ)).toBeNull();
  });
});
