// Faux serveur LLM (API OpenAI-compatible) pour les parcours navigateur, en node:http.
import { createServer } from "node:http";

export type FakeLlmE2E = { url: string; stop(): Promise<void>; setReply(reply: string): void };

export async function startFakeLlm(opts: {
  apiKey: string;
  models: unknown[];
  /** Réponse du modèle ; une fonction reçoit le corps de la requête (modèle, messages, schéma). */
  reply: string | ((body: Record<string, unknown>) => string);
  /** Coût annoncé dans `usage.cost`, comme OpenRouter (en dollars). */
  usageCost?: number;
  /**
   * API Decisions d'OpenRouter : probabilité de « oui » pour une question, d'après sa consigne (qui contient le
   * chemin de la Catégorie). Par défaut 0.
   */
  decide?: (instructions: string, body: Record<string, unknown>) => number;
  /** Délai avant chaque réponse de décision, pour observer un tri en cours. */
  delayMs?: number;
}): Promise<FakeLlmE2E> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", async () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      const deciding = req.url?.endsWith("/api/alpha/decisions") || req.url?.endsWith("/chat/completions");
      if (deciding && opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
      if (!req.headers.authorization?.includes(opts.apiKey))
        return send(401, { error: { message: "Invalid API key" } });
      if (req.url?.includes("/models")) return send(200, { object: "list", data: opts.models });
      if (req.url?.includes("/api/v1/benchmarks")) return send(200, { data: [] });
      if (req.url?.endsWith("/api/alpha/decisions")) {
        const body = JSON.parse(raw || "{}") as {
          model: string;
          questions: Record<string, { instructions: string }>;
        };
        const answers = Object.fromEntries(
          Object.entries(body.questions).map(([k, q]) => [
            k,
            { noul: opts.decide?.(q.instructions, body) ?? 0 },
          ]),
        );
        return send(200, {
          id: "d1",
          model: body.model,
          answers,
          usage: {
            input_tokens: 100,
            output_tokens: 0,
            ...(opts.usageCost === undefined ? {} : { cost: opts.usageCost }),
          },
        });
      }
      if (req.url?.endsWith("/chat/completions")) {
        const body = JSON.parse(raw || "{}") as { model?: string } & Record<string, unknown>;
        const content = typeof opts.reply === "function" ? opts.reply(body) : opts.reply;
        return send(200, {
          id: "c1",
          object: "chat.completion",
          created: 0,
          model: body.model,
          choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content } }],
          usage: {
            prompt_tokens: 1,
            completion_tokens: 1,
            total_tokens: 2,
            ...(opts.usageCost === undefined ? {} : { cost: opts.usageCost }),
          },
        });
      }
      send(404, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () => new Promise((r) => server.close(() => r())),
    setReply: (reply) => {
      opts.reply = reply;
    },
  };
}
