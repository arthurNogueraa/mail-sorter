import { afterEach, describe, expect, test } from "bun:test";
import { api, listOf, NO_RESPONSE } from "../src/api";
import { connection } from "../src/connection";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const fakeFetch = (impl: () => Promise<Response>) => {
  globalThis.fetch = Object.assign(impl, { preconnect: () => {} }) as typeof fetch;
};

describe("api", () => {
  test("serveur injoignable : statut 0, erreur lisible, connexion signalée perdue", async () => {
    fakeFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    const r = await api<{ error: string }>("GET", "/api/mailboxes");
    expect(r.status).toBe(NO_RESPONSE);
    expect(r.data.error).toContain("Le serveur ne répond pas");
    expect(connection.online).toBe(false);
  });

  test("réponse qui n'est pas du JSON : erreur lisible au lieu d'une exception", async () => {
    fakeFetch(() => Promise.resolve(new Response("<html>Bad Gateway</html>", { status: 502 })));
    const r = await api<{ error: string }>("POST", "/api/mailboxes/1/passages");
    expect(r.status).toBe(502);
    expect(r.data.error).toBe("Réponse inattendue du serveur (code 502).");
    expect(connection.online).toBe(true);
  });

  test("réponse normale inchangée", async () => {
    fakeFetch(() => Promise.resolve(Response.json([{ id: 1 }])));
    const r = await api<{ id: number }[]>("GET", "/api/mailboxes");
    expect(r).toEqual({ status: 200, data: [{ id: 1 }] });
  });
});

test("listOf : une erreur devient une liste vide", () => {
  expect(listOf({ error: "x" })).toEqual([]);
  expect(listOf([1, 2])).toEqual([1, 2]);
});
