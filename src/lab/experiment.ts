import type { Client, Tool } from "@modelcontextprotocol/client";
import { z } from "zod";
import { connectDomain } from "../mcp/client.ts";
import { domains } from "../mcp/domain-tools.ts";
import { datasetVersion } from "../mcp/fixtures.ts";
import type { Message, ModelAdapter, ModelTool } from "../model/ollama.ts";
import { executeJavaScript } from "../sandbox/sandbox.ts";
import { sandboxLimits } from "../sandbox/protocol.ts";
import type { Outcome } from "../sandbox/protocol.ts";
import { evaluate, tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";

export const strategies = ["traditional", "search", "code"] as const;
type Strategy = typeof strategies[number];
const budget = { turns: 8, tools: 24, wallMs: 90_000, sandboxMs: 10_000, concurrency: 4 } as const;
type Event = {
  id: number; parentId?: number; kind: string; name: string;
  startMs: number; durationMs?: number; input?: unknown; output?: unknown; error?: string;
};

function definition(name: string, description: string, parameters: Record<string, unknown>): ModelTool {
  return { type: "function", function: { name, description, parameters } };
}

const searchSchema = z.strictObject({ query: z.string().min(1).max(200) });
const scriptSchema = z.strictObject({ source: z.string().min(1) });
const searchTool = definition(
  "search_tools", "Find relevant tools with a short query describing the data and operation you need.",
  z.toJSONSchema(searchSchema),
);
const executeTool = definition(
  "execute_js",
  "Run a JavaScript function body with await and return. Call revealed tools as await tools.NAME({ ...arguments }). Return a JSON value. Each execution starts fresh.",
  z.toJSONSchema(scriptSchema),
);

function words(value: string) {
  return [...new Set(value.toLowerCase().match(/[a-z0-9]+/g)?.map(term => term.replace(/s$/, "")))];
}

function search(catalog: Tool[], query: string) {
  const terms = words(query);
  return catalog.map((tool, order) => {
    const name = words(tool.name);
    const description = words(tool.description ?? "");
    const score = terms.reduce((sum, word) => sum + (name.includes(word) ? 5 : description.includes(word) ? 1 : 0), 0);
    return { tool, order, score };
  }).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order).slice(0, 4).map(item => item.tool);
}

function describeTool(tool: Tool) {
  return [tool.description, tool.outputSchema ? `Returns ${JSON.stringify(tool.outputSchema)}` : ""]
    .filter(Boolean).join(" ");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function runEpisode(
  model: ModelAdapter, taskId: TaskId, strategy: Strategy,
  { seed, latencyMs }: { seed: number; latencyMs: number },
) {
  const task = tasks[taskId];
  const origin = performance.now();
  const events: Event[] = [];
  const signal = AbortSignal.timeout(budget.wallMs);
  const clients: Client[] = [];
  const catalog: Tool[] = [];
  const route = new Map<string, Client>();
  const revealed = new Set<string>();
  const active = new Set<Promise<Outcome>>();
  let reservedCalls = 0;
  let toolAttempts = 0;
  let submitted: unknown;
  const instruction = [
    "Find the answer using tool results. Submit it by calling submit_answer with the requested fields. The submit_answer call is required for scoring.",
    strategy === "traditional" ? "" : "Use search_tools to reveal a capability before calling it.",
    strategy === "code" ? "Call execute_js to use the revealed methods. Its source is a JavaScript function body, with an injected tools object. Inside the code, await tools.METHOD(args) and return a JSON value." : "",
  ].filter(Boolean).join(" ");
  const messages: Message[] = [{ role: "system", content: instruction }, { role: "user", content: task.instruction }];
  const submit = definition("submit_answer", "Submit the final answer after gathering the requested data.", z.toJSONSchema(task.schema));

  async function observe<T>(kind: string, name: string, input: unknown, operation: (id: number) => Promise<T>, parentId?: number) {
    const start = performance.now();
    const event: Event = { id: events.length + 1, parentId, kind, name, startMs: start - origin, input };
    events.push(event);
    try {
      const output = await operation(event.id);
      event.output = output;
      return output;
    } catch (error) {
      event.error = errorText(error);
      throw error;
    } finally {
      event.durationMs = performance.now() - start;
    }
  }

  async function invoke(
    name: string, args: Record<string, unknown>, callSignal: AbortSignal,
    parentId: number, visible: ReadonlySet<string>,
  ): Promise<Outcome> {
    return observe("tool", name, args, async () => {
      const client = route.get(name);
      if (!client || !visible.has(name)) return { ok: false, error: "Tool was not revealed" };
      if (reservedCalls >= budget.tools) return { ok: false, error: "Underlying tool budget exhausted" };
      reservedCalls++;
      while (active.size >= budget.concurrency) await Promise.race(active);

      const invocation = (async (): Promise<Outcome> => {
        try {
          callSignal.throwIfAborted();
          toolAttempts++;
          const result = await client.callTool({ name, arguments: args }, { signal: callSignal });
          if (result.isError) {
            const detail = result.content.find(item => item.type === "text");
            return { ok: false, error: detail?.text ?? "MCP returned a tool error" };
          }
          const output = { ok: true, value: result.structuredContent } as const;
          if (Buffer.byteLength(JSON.stringify(output)) > sandboxLimits.resultBytes) {
            return { ok: false, error: "Tool response exceeds the byte limit" };
          }
          return output;
        } catch (error) {
          return { ok: false, error: errorText(error) };
        }
      })();
      active.add(invocation);
      try {
        return await invocation;
      } finally {
        active.delete(invocation);
      }
    }, parentId);
  }

  let outcome = "turn_budget";
  let failure: string | undefined;
  try {
    for (const domain of domains) {
      await observe("mcp", "tools/list", { domain }, async () => {
        const client = await connectDomain(domain, seed, latencyMs);
        clients.push(client);
        const { tools } = await client.listTools(undefined, { signal });
        for (const tool of tools) {
          if (route.has(tool.name)) throw new Error(`Tool name collision for ${tool.name}`);
          catalog.push(tool);
          route.set(tool.name, client);
        }
        return tools;
      });
    }
    if (strategy === "traditional") for (const tool of catalog) revealed.add(tool.name);
    for (let turn = 0; turn < budget.turns; turn++) {
      const visible = new Set(revealed);
      const available = catalog.filter(tool => visible.has(tool.name));
      const functions = [submit];
      if (strategy !== "traditional") functions.push(searchTool);
      if (strategy === "code" && available.length) {
        functions.push(executeTool);
        messages[0] = {
          role: "system", content: `${instruction}\nRevealed tools:\n${available.map(tool =>
            `await tools.${tool.name}(args). Argument schema ${JSON.stringify(tool.inputSchema)}. ${describeTool(tool)}`).join("\n")}`,
        };
      }
      if (strategy !== "code") {
        functions.push(...available.map(tool => definition(tool.name, describeTool(tool), tool.inputSchema)));
      }

      const modelEventId = events.length + 1;
      const requestMessages = [...messages];
      const response = await observe("model", "ollama.chat", {
        messages: requestMessages, tools: functions, turn: turn + 1,
      }, () => model.chat(requestMessages, functions, signal));
      const calls = response.message.tool_calls ?? [];
      if (!calls.length) {
        submitted = response.message.content;
        outcome = "unstructured_answer";
        break;
      }
      if (calls.length === 1 && calls[0].function.name === "submit_answer") {
        submitted = calls[0].function.arguments;
        outcome = "submitted";
        break;
      }

      messages.push({ role: "assistant", ...response.message });
      const results = await Promise.all(calls.map(async call => {
        const { name, arguments: args } = call.function;
        let result: Outcome;
        if (name === "submit_answer") {
          result = { ok: false, error: "Submit the final answer in a standalone call" };
        } else if (name === "search_tools" && strategy !== "traditional") {
          result = await observe("discovery", name, args, async () => {
            const input = searchSchema.safeParse(args);
            if (!input.success) return { ok: false, error: "Provide a nonempty search query" };
            const names = search(catalog, input.data.query).map(tool => tool.name);
            names.forEach(name => revealed.add(name));
            return { ok: true, value: { names } };
          }, modelEventId);
        } else if (name === "execute_js" && strategy === "code" && available.length) {
          result = await observe("sandbox", name, args, async id => {
            const input = scriptSchema.safeParse(args);
            if (!input.success) return { ok: false, error: "Provide a JavaScript source string" };
            return executeJavaScript(input.data.source, available.map(tool => tool.name),
              (tool, input, abort) => invoke(tool, input, abort, id, visible),
              { signal, timeoutMs: budget.sandboxMs, maxCalls: budget.tools });
          }, modelEventId);
        } else if (strategy === "code") {
          result = { ok: false, error: "Business tools can only run inside execute_js in Code Mode" };
          await observe("tool_rejected", name, args, async () => result, modelEventId);
        } else {
          result = await invoke(name, args, signal, modelEventId, visible);
        }
        return {
          role: "tool" as const, tool_name: name, tool_call_id: call.id, content: JSON.stringify(result),
        };
      }));
      messages.push(...results);
    }
  } catch (error) {
    outcome = signal.aborted ? "timeout" : "execution_error";
    failure = errorText(error);
  } finally {
    await Promise.allSettled(clients.map(client => client.close()));
  }

  return {
    taskId, instruction: task.instruction, level: task.level,
    strategy, seed, latencyMs, datasetVersion, catalogSize: catalog.length,
    outcome, failure, submitted, ...evaluate(taskId, seed, submitted),
    budget, toolAttempts, durationMs: performance.now() - origin, events,
  };
}
