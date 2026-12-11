import { describe, expect, test } from "bun:test";
import { classifyModel } from "../src/model-classification";

describe("classement des modèles : seuls les modèles de décision sont proposés", () => {
  test("Anthropic : tous les modèles listés sont des modèles de décision", () => {
    expect(classifyModel({ source: "anthropic", id: "claude-haiku-5-5" })).toEqual({ verdict: "decision" });
  });

  test("OpenRouter : texte vers texte avec sortie structurée → décision", () => {
    expect(
      classifyModel({
        source: "openrouter",
        id: "openai/gpt-4.1-mini",
        inputModalities: ["text", "image"],
        outputModalities: ["text"],
        supportedParameters: ["temperature", "response_format", "structured_outputs", "tools"],
      }),
    ).toEqual({ verdict: "decision" });
  });

  test("OpenRouter : texte vers texte sans sortie structurée ni outils → exclu", () => {
    const v = classifyModel({
      source: "openrouter",
      id: "vieux/modele-chat",
      inputModalities: ["text"],
      outputModalities: ["text"],
      supportedParameters: ["temperature", "max_tokens"],
    });
    expect(v.verdict).toBe("excluded");
  });

  test("OpenRouter : un modèle qui produit des images → exclu", () => {
    const v = classifyModel({
      source: "openrouter",
      id: "google/gemini-image",
      inputModalities: ["text"],
      outputModalities: ["image", "text"],
      supportedParameters: ["response_format"],
    });
    expect(v.verdict).toBe("excluded");
  });

  test.each([
    "text-embedding-3-small",
    "nomic-embed-text:latest",
    "whisper-1",
    "tts-1-hd",
    "gpt-4o-mini-tts",
    "gpt-4o-transcribe",
    "dall-e-3",
    "gpt-image-1",
    "omni-moderation-latest",
    "bge-reranker-v2-m3",
    "gpt-4o-realtime-preview",
  ])("OpenAI-compatible : %p est exclu d'office", (id) => {
    expect(classifyModel({ source: "openai-compatible", id }).verdict).toBe("excluded");
  });

  test.each(["gpt-4.1-mini", "llama3.1:8b", "qwen2.5-7b-instruct", "mistral-small"])(
    "OpenAI-compatible : %p doit d'abord réussir un test de sortie structurée",
    (id) => {
      expect(classifyModel({ source: "openai-compatible", id })).toEqual({ verdict: "needs-test" });
    },
  );
});
