// Faux serveur HTTP qui imite les API OpenAI-compatible et Anthropic, pour tester les vrais SDK.
export type FakeLlm = {
  url: string;
  /** Change le comportement du faux serveur en cours de test. */
  set(next: FakeLlmOptions): void;
  requests: {
    path: string;
    body: unknown;
    auth: string | null;
    xApiKey: string | null;
    bearer: string | null;
  }[];
  /** Nombre maximal de requêtes traitées en même temps depuis le démarrage. */
  peakConcurrency(): number;
  stop(): void;
};

export type FakeLlmOptions = {
  apiKey?: string;
  models?: unknown[];
  /** Contenu renvoyé par le modèle (texte de la réponse de chat), éventuellement selon la requête. */
  reply?: string | ((body: unknown) => string);
  status?: number;
  /** En-tête Retry-After renvoyé avec `status`. */
  retryAfterSeconds?: number;
  /** Anthropic : contenu de l'appel d'outil renvoyé quand la requête force un outil. */
  toolInput?: unknown;
  /** Délai de réponse (ms), pour observer les appels simultanés. */
  delayMs?: number;
  /** Coût annoncé dans `usage.cost` (comme OpenRouter), en dollars. */
  usageCost?: number;
  /** API Decisions d'OpenRouter : réponses par clé de question, selon la requête. */
  decisions?: (body: { model: string; questions: Record<string, unknown> }) => Record<string, unknown>;
  /** API benchmarks d'OpenRouter (`task_type=decision`). */
  benchmarks?: unknown[];
};

export function startFakeLlm(opts: FakeLlmOptions = {}): FakeLlm {
  const requests: FakeLlm["requests"] = [];
  let inFlight = 0;
  let peak = 0;
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      inFlight++;
      peak = Math.max(peak, inFlight);
      try {
        if (opts.delayMs) await Bun.sleep(opts.delayMs);
        return await handleRequest(req);
      } finally {
        inFlight--;
      }
    },
  });
  async function handleRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const auth = req.headers.get("authorization") ?? req.headers.get("x-api-key");
    const body = req.method === "POST" ? await req.json() : undefined;
    requests.push({
      path: url.pathname,
      body,
      auth,
      xApiKey: req.headers.get("x-api-key"),
      bearer: req.headers.get("authorization"),
    });
    if (opts.status) {
      return Response.json(
        { error: { message: "erreur simulée" } },
        {
          status: opts.status,
          headers: opts.retryAfterSeconds ? { "retry-after": String(opts.retryAfterSeconds) } : {},
        },
      );
    }
    if (opts.apiKey && !auth?.includes(opts.apiKey)) {
      return Response.json({ error: { message: "Invalid API key" } }, { status: 401 });
    }
    if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: opts.models ?? [] });
    if (url.pathname.endsWith("/api/v1/benchmarks")) return Response.json({ data: opts.benchmarks ?? [] });
    if (url.pathname.endsWith("/api/alpha/decisions")) {
      const b = body as { model: string; questions: Record<string, unknown> };
      const answers = opts.decisions
        ? opts.decisions(b)
        : Object.fromEntries(Object.keys(b.questions).map((k) => [k, { noul: 0.5, confidence: 0.5 }]));
      return Response.json({
        id: "dec-1",
        model: `${b.model}-20261014`,
        provider: "Fake",
        answers,
        usage: {
          input_tokens: 120,
          output_tokens: 0,
          ...(opts.usageCost === undefined ? {} : { cost: opts.usageCost }),
        },
      });
    }
    if (url.pathname.endsWith("/chat/completions")) {
      return Response.json({
        id: "chatcmpl-1",
        object: "chat.completion",
        created: 0,
        model: (body as { model: string }).model,
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: {
              role: "assistant",
              content: typeof opts.reply === "function" ? opts.reply(body) : (opts.reply ?? "ok"),
            },
          },
        ],
        usage: {
          prompt_tokens: 5,
          completion_tokens: 1,
          total_tokens: 6,
          ...(opts.usageCost === undefined ? {} : { cost: opts.usageCost }),
        },
      });
    }
    if (url.pathname.endsWith("/messages")) {
      const tools = (body as { tools?: { name: string }[] }).tools;
      if (tools?.length && opts.toolInput !== undefined) {
        return Response.json({
          id: "msg_2",
          type: "message",
          role: "assistant",
          model: (body as { model: string }).model,
          content: [{ type: "tool_use", id: "toolu_1", name: tools[0]?.name, input: opts.toolInput }],
          stop_reason: "tool_use",
          usage: { input_tokens: 50, output_tokens: 20 },
        });
      }
      return Response.json({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: (body as { model: string }).model,
        content: [
          {
            type: "text",
            text: typeof opts.reply === "function" ? opts.reply(body) : (opts.reply ?? "ok"),
          },
        ],
        stop_reason: "end_turn",
        usage: { input_tokens: 5, output_tokens: 1 },
      });
    }
    return new Response("not found", { status: 404 });
  }
  return {
    url: `http://127.0.0.1:${server.port}`,
    requests,
    peakConcurrency: () => peak,
    set: (next) => Object.assign(opts, { status: undefined, retryAfterSeconds: undefined }, next),
    stop: () => server.stop(true),
  };
}
