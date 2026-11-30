import { z } from "zod";

const toolCall = z.object({
  id: z.string().optional(),
  function: z.object({
    index: z.number().int().optional(), name: z.string(), arguments: z.record(z.string(), z.unknown()),
  }),
});
const usageCounter = z.number().nonnegative().optional();
const chatResponse = z.object({
  message: z.object({ content: z.string(), tool_calls: z.array(toolCall).optional() }),
  done_reason: z.string().optional(),
  prompt_eval_count: usageCounter,
  prompt_eval_cached_count: usageCounter,
  eval_count: usageCounter,
  total_duration: usageCounter,
  load_duration: usageCounter,
  prompt_eval_duration: usageCounter,
  eval_duration: usageCounter,
});

export type ToolCall = z.infer<typeof toolCall>;
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; content: string; tool_name: string; tool_call_id?: string };
export type ModelTool = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};
export type ModelConfig = {
  model: string;
  context: number;
  maxOutput: number;
  samplingSeed: number;
  keepAlive: string | number;
};
export type ChatOptions = { format?: Record<string, unknown>; maxOutput?: number };
export type ModelAdapter = {
  config: ModelConfig;
  chat(messages: Message[], tools: ModelTool[], signal: AbortSignal, options?: ChatOptions): Promise<z.infer<typeof chatResponse>>;
};

const inferenceOptions = { temperature: 0, think: false, truncate: false } as const;

const registryResponse = z.object({
  models: z.array(z.object({
    name: z.string(), digest: z.string(), size: z.number(),
    details: z.object({
      parameter_size: z.string().optional(), quantization_level: z.string().optional(),
    }),
  })),
});

export class OllamaRequestError extends Error {
  readonly kind: "context_overflow" | "provider_error";

  constructor(path: string, status: number, detail: string) {
    super(`Ollama ${path} returned HTTP ${status}: ${detail}`);
    this.kind = /context length|context window|exceeds.*context|prompt.*too long|too many tokens|input length/i.test(detail)
      ? "context_overflow" : "provider_error";
  }
}

export class Ollama implements ModelAdapter {
  readonly config: ModelConfig;
  readonly endpoint: URL;

  constructor(config: ModelConfig, endpoint = "http://127.0.0.1:11434") {
    this.config = config;
    this.endpoint = new URL(endpoint);
    if (
      this.endpoint.protocol !== "http:" ||
      !["127.0.0.1", "localhost", "[::1]"].includes(this.endpoint.hostname) ||
      this.endpoint.username || this.endpoint.password
    ) {
      throw new Error("The Ollama endpoint must be a local HTTP URL");
    }
  }

  async #request(path: string, signal: AbortSignal, body?: unknown): Promise<unknown> {
    const response = await fetch(new URL(path, this.endpoint), {
      signal, redirect: "error",
      ...(body === undefined ? {} : {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) throw new OllamaRequestError(path, response.status, (await response.text()).slice(0, 500));
    return response.json();
  }

  async describe(signal: AbortSignal) {
    const [registry, version, show] = await Promise.all([
      this.#request("/api/tags", signal).then(registryResponse.parse),
      this.#request("/api/version", signal).then(z.object({ version: z.string() }).parse),
      this.#request("/api/show", signal, { model: this.config.model })
        .then(z.object({ capabilities: z.array(z.string()), template: z.string().optional() }).parse),
    ]);
    const model = registry.models.find(item => item.name === this.config.model);
    if (!model) throw new Error(`No local artifact found for ${this.config.model}`);
    if (!show.capabilities.includes("tools")) throw new Error("The checkpoint does not declare tool calling");
    return { runtime: "ollama", version: version.version, ...model, ...show, config: { ...this.config, ...inferenceOptions } };
  }

  async setResidency(keepAlive: string | number, signal: AbortSignal) {
    await this.#request("/api/generate", signal, {
      model: this.config.model, keep_alive: keepAlive, stream: false,
      options: { num_ctx: this.config.context },
    });
  }

  async loaded(signal: AbortSignal) {
    const response = await this.#request("/api/ps", signal);
    return z.object({
      models: z.array(z.object({
        name: z.string(), size: z.number(), size_vram: z.number(),
        context_length: z.number().optional(),
      })),
    }).parse(response).models.find(model => model.name === this.config.model);
  }

  async chat(messages: Message[], tools: ModelTool[], signal: AbortSignal, request?: ChatOptions) {
    const { model, context, maxOutput, samplingSeed, keepAlive } = this.config;
    const response = await this.#request("/api/chat", signal, {
      model, messages, tools, stream: false, think: inferenceOptions.think, keep_alive: keepAlive, truncate: inferenceOptions.truncate,
      format: request?.format,
      options: { num_ctx: context, num_predict: request?.maxOutput ?? maxOutput, temperature: inferenceOptions.temperature, seed: samplingSeed },
    });
    return chatResponse.parse(response);
  }
}
