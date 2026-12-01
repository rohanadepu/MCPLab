import { Buffer } from "node:buffer";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { toolModeArms } from "./strategy-names.ts";

const controls = new Set(["submit_answer", "search_tools", "execute_js", "tool_search", "tool_describe", "dispatch_action"]);
const metadataPaths = new Set(["/api/tags", "/api/show", "/api/version", "/api/ps"]);
const workspaceTool = /^lab-(?:delivery|observability|commerce|analytics|support)__[A-Za-z0-9_-]+$/;

type Usage = { prompt_eval_count?: number; eval_count?: number; prompt_eval_cached_count?: number;
  total_duration?: number; load_duration?: number; done_reason?: string };
type Request = {
  bytes: number; catalogNames: string[]; requestOptions: unknown; status?: number;
  ms?: number; usage?: Usage; error?: string;
};
export const comparisonArms = [...toolModeArms, "lab-direct", "lab-search", "lab-code",
  "openclaw-direct", "openclaw-search", "openclaw-code"] as const;
export type WireTrial = {
  seed: number; arm: typeof comparisonArms[number];
  signal: AbortSignal; requests: Request[]; block?: string;
};

function parseOllamaResult(raw: string, stream: boolean): Record<string, unknown> | undefined {
  if (!raw) return undefined;
  const line = stream ? raw.trimEnd().split("\n").at(-1) : raw;
  try {
    return JSON.parse(line ?? "");
  } catch {
    return undefined;
  }
}

export async function startWire(upstream: string, model: string, context: number, maxOutput: number, current: WireTrial) {
  const server = createServer(async (req, res) => {
    const started = performance.now();
    if (!req.url) { res.writeHead(503).end(); return; }
    let entry: Request | undefined;
    try {
      const path = req.url;
      const isChat = path === "/api/chat" && req.method === "POST";
      if (!isChat && !metadataPaths.has(path)) {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      let body = Buffer.concat(chunks).toString("utf8");
      let stream = false;
      if (isChat) {
        const parsed = JSON.parse(body);
        if (parsed.model !== model) throw new Error("Unexpected checkpoint requested");
        const names: string[] = (parsed.tools ?? []).map((tool: {function: {name: string}}) => tool.function.name);
        if (current.arm.startsWith("openclaw") && names.some(name =>
          !workspaceTool.test(name) && !controls.has(name) &&
          !(current.arm === "openclaw-code" && (name === "exec" || name === "wait")))) {
          current.block = "OpenClaw tried to expose tools outside the benchmark allowlist: " + names.join(", ");
          throw new Error(current.block);
        }
        if (current.requests.length >= 8) {
          current.block = "Model request cap reached";
          res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: current.block }));
          return;
        }
        stream = parsed.stream !== false;
        const requestOptions = parsed.options;
        body = JSON.stringify({
          ...parsed, think: false, truncate: false, keep_alive: "15m",
          options: { ...requestOptions, num_ctx: context, num_predict: Math.min(requestOptions?.num_predict ?? maxOutput, maxOutput),
            seed: current.seed, temperature: 0 },
        });
        entry = { bytes: Buffer.byteLength(body), catalogNames: names, requestOptions };
        current.requests.push(entry);
      }
      const response = await fetch(new URL(path, upstream), {
        method: req.method, signal: current.signal, redirect: "error",
        ...(body ? { headers: { "content-type": "application/json" }, body } : {}),
      });
      if (entry) entry.status = response.status;
      res.writeHead(response.status, { "content-type": response.headers.get("content-type") ?? "application/json" });
      const reader = response.body?.getReader();
      const output: Buffer[] = [];
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = Buffer.from(value);
          if (entry) output.push(chunk);
          if (!res.destroyed) res.write(chunk);
        }
      }
      if (entry) {
        const raw = Buffer.concat(output).toString("utf8");
        const last = parseOllamaResult(raw, stream && response.ok);
        if (response.ok && last?.done === true) {
          const { prompt_eval_count, eval_count, prompt_eval_cached_count, total_duration, load_duration, done_reason } = last;
          entry.usage = { prompt_eval_count, eval_count, prompt_eval_cached_count, total_duration, load_duration, done_reason } as Usage;
        } else entry.error = String(last?.error ?? "Incomplete model response").slice(0, 600);
      }
      res.end();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (entry) entry.error = message;
      if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: message }));
    } finally {
      if (entry) entry.ms = performance.now() - started;
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    url: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
    close() { server.closeAllConnections(); server.close(); },
  };
}

export function wireTotals(requests: Request[]) {
  const counted = requests.flatMap(request => request.usage?.prompt_eval_count == null || request.usage.eval_count == null
    ? [] : [request.usage.prompt_eval_count + request.usage.eval_count]);
  return {
    requests: requests.length, countedRequests: counted.length,
    tokens: counted.length > 0 && counted.length === requests.length ? counted.reduce((a, b) => a + b, 0) : null,
    observedTokens: counted.length ? counted.reduce((a, b) => a + b, 0) : null,
    requestBytes: requests.reduce((total, request) => total + request.bytes, 0),
    modelRequestMs: requests.reduce((total, request) => total + (request.ms ?? 0), 0),
  };
}
