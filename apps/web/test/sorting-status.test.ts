import { expect, test } from "bun:test";
import { sortingStatus } from "../src/sorting-status";

const NOW = Date.parse("2026-12-11T10:00:00Z");
const box = (o: Partial<{ active: boolean; status: string; nextRunAt: string | null }> = {}) => ({
  active: true,
  state: { status: o.status ?? "idle" },
  nextRunAt: o.nextRunAt === undefined ? "2026-12-11T10:03:00Z" : o.nextRunAt,
  ...(o.active === undefined ? {} : { active: o.active }),
});

test("sans Boîte active : invite à en activer une", () => {
  expect(sortingStatus([], NOW)).toEqual({ tone: "off", label: "Aucune Boîte active" });
  expect(sortingStatus([box({ active: false })], NOW).tone).toBe("off");
});

test("le prochain Passage le plus proche, en minutes", () => {
  expect(sortingStatus([box(), box({ nextRunAt: "2026-12-11T10:01:30Z" })], NOW)).toEqual({
    tone: "ok",
    label: "Prochain passage dans 2 min",
  });
  expect(sortingStatus([box({ nextRunAt: "2026-12-11T10:00:20Z" })], NOW).label).toBe(
    "Prochain passage dans moins d'une minute",
  );
});

test("au-delà d'une heure : l'heure du Passage", () => {
  expect(sortingStatus([box({ nextRunAt: "2026-12-11T13:05:00Z" })], NOW, "UTC").label).toBe(
    "Prochain passage à 13:05",
  );
});

test("une Boîte en pause est signalée, même si une autre tourne", () => {
  expect(sortingStatus([box(), box({ status: "paused" })], NOW)).toEqual({
    tone: "warn",
    label: "Une Boîte en pause",
  });
});
