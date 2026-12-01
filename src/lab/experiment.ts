import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client, Tool } from "@modelcontextprotocol/client";
import { z } from "zod";
import { connectDomain } from "../mcp/client.ts";
import type { CatalogSize } from "../mcp/catalog.ts";
import { toolsets } from "../mcp/domain-tools.ts";
import { readSupportState } from "../mcp/support-state.ts";
import { prepareSupportTrial } from "./prepare-support-trial.ts";
import { checkSupportState } from "./support-scenarios.ts";
import { recordedSupportCalls, verifySupportWorkflow } from "./support-workflow.ts";
import type { writeVerificationSchema } from "./support-workflow.ts";
import { datasetVersion, evaluationDate } from "../mcp/fixtures.ts";
import { OllamaRequestError } from "../model/ollama.ts";
import type { Message, ModelAdapter, ModelTool } from "../model/ollama.ts";
import { executeJavaScript } from "../sandbox/sandbox.ts";
import { sandboxLimits } from "../sandbox/protocol.ts";
import type { Outcome } from "../sandbox/protocol.ts";
import { evaluate, tasks } from "./tasks.ts";
import { formattingMessages, parseAnswer } from "./final-answer.ts";
import { chooseStrategy, fixedStrategies } from "./routing.ts";
import type { FixedStrategy } from "./routing.ts";
import { chooseShortlistStrategy } from "./routing-shortlist.ts";
import { RepeatedEvidence } from "./repeated-evidence.ts";
import type { TaskId } from "./tasks.ts";

export const strategies = [...fixedStrategies, "mcp-dispatch"] as const;
export type Strategy = typeof strategies[number];
export const schemaModes = ["input-output", "input-only"] as const;
export type SchemaMode = typeof schemaModes[number];
type EpisodeOptions = {
  seed: number; latencyMs: number; catalogSize?: CatalogSize;
  catalogSeed?: number; schemaMode?: SchemaMode; progressGuard?: boolean; signal?: AbortSignal; supportFile?: string;
  dispatchPolicy?: "shortlist" | "refined-shortlist" | "refined-read-only";
  userInstruction?: string;
  routingInstruction?: string;
};
const budget = { turns: 8, tools: 24, wallMs: 90_000, sandboxMs: 10_000, concurrency: 4 } as const;
export type Event = {
  id: number; parentId?: number; kind: string; name: string;
  startMs: number; durationMs?: number; input?: unknown; output?: unknown; error?: string; brokered?: boolean;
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
  'Run a short async JavaScript body. Example: const row = await tools.lookup({ id: "example" }); return row; Use revealed tools and omit unused optional arguments. Each execution starts fresh.',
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

function describeTool(tool: Tool, schemaMode: SchemaMode) {
  return [tool.description, schemaMode === "input-output" && tool.outputSchema ? `Returns ${JSON.stringify(tool.outputSchema)}` : ""]
    .filter(Boolean).join(" ");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function runEpisode(
  model: ModelAdapter, taskId: TaskId, requestedStrategy: Strategy,
  { seed, latencyMs, catalogSize = 10, catalogSeed = seed, schemaMode = "input-output",
    progressGuard = false, signal: cancellation, supportFile, dispatchPolicy, userInstruction, routingInstruction }: EpisodeOptions,
) {
  const task = tasks[taskId];
  const requestInstruction = userInstruction ?? task.instruction;
  const routingText = routingInstruction ?? requestInstruction;
  let ownedSupport: string | undefined;
  let startingLedgerLength: number | undefined;
  let strategy: FixedStrategy | undefined = requestedStrategy === "mcp-dispatch" ? undefined : requestedStrategy;
  let routing: (ReturnType<typeof chooseStrategy> & { initiallyRevealed?: string[] }) | undefined;
  const origin = performance.now();
  const events: Event[] = [];
  const deadline = AbortSignal.timeout(budget.wallMs);
  const signal = cancellation ? AbortSignal.any([deadline, cancellation]) : deadline;
  const clients: Client[] = [];
  const catalog: Tool[] = [];
  const route = new Map<string, Client>();
  const revealed = new Set<string>();
  const active = new Set<Promise<Outcome>>();
  let reservedCalls = 0;
  let toolAttempts = 0;
  let submitted: unknown;
  let rawCandidate: unknown;
  let answerFormat: "native" | "json_text" | "reformatted" | undefined;
  let timeoutStage: string | undefined;
  const repeatedEvidence = progressGuard ? new RepeatedEvidence() : undefined;
  let roundsWithoutNewResults = 0;
  const stableFailures = new Map<string, { outcome: Extract<Outcome, { ok: false }>; repeats: number }>();
  let catalogOrderSha256: string | undefined;
  const answerSchema = z.toJSONSchema(task.schema);
  const submit = definition("submit_answer", "Submit the final answer after gathering the requested data.", answerSchema);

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
    return observe("tool", name, args, async eventId => {
      const client = route.get(name);
      if (!client || !visible.has(name)) return { ok: false, error: "Tool was not revealed" };
      if (reservedCalls >= budget.tools) return { ok: false, error: "Underlying tool budget exhausted" };
      reservedCalls++;
      while (active.size >= budget.concurrency) await Promise.race(active);

      const invocation = (async (): Promise<Outcome> => {
        try {
          callSignal.throwIfAborted();
          toolAttempts++;
          events[eventId - 1].brokered = true;
          const result = await client.callTool({ name, arguments: args }, { signal: callSignal });
          if (result.isError) {
            const detail = result.content.find(item => item.type === "text")?.text ?? "MCP returned a tool error";
            if (detail.startsWith("Input validation error: Invalid arguments for tool")) {
              const hint = Object.values(args).includes(null) ? " Omit optional fields with no value." : "";
              return { ok: false, errorCode: "invalid_arguments", error: detail + hint };
            }
            return { ok: false, error: detail };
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

  async function finalize(
    candidate: unknown, channel: "native" | "json_text", turn: number, parentId: number, doneReason?: string,
  ) {
    rawCandidate = candidate;
    const parsed = task.schema.safeParse(channel === "json_text" && typeof candidate === "string"
      ? parseAnswer(candidate) : candidate);
    if (parsed.success) {
      submitted = parsed.data;
      answerFormat = channel;
      outcome = "submitted";
      return;
    }
    submitted = candidate;
    outcome = doneReason === "length" ? "output_limit"
      : channel === "native" ? "invalid_answer" : "unstructured_answer";
    if (doneReason === "length" || turn + 1 >= budget.turns
      || (typeof candidate === "string" && !candidate.trim())) return;

    const requestMessages = formattingMessages(requestInstruction, candidate, answerSchema);
    const repaired = await observe("model", "ollama.chat", {
      messages: requestMessages, tools: [], turn: turn + 2, stage: "answer_format",
      schemaBytes: Buffer.byteLength(JSON.stringify(answerSchema)),
      intermediateBytes: 0,
    }, () => model.chat(requestMessages, [], signal, {
      format: answerSchema, maxOutput: Math.min(model.config.maxOutput, 384),
    }), parentId);
    signal.throwIfAborted();
    const formatted = task.schema.safeParse(parseAnswer(repaired.message.content));
    if (formatted.success) {
      submitted = formatted.data;
      answerFormat = "reformatted";
      outcome = "submitted";
    } else if (repaired.done_reason === "length") outcome = "output_limit";
  }

  async function runGuest(source: string, names: string[], visible: ReadonlySet<string>, id: number):
    Promise<{ outcome: Outcome; evidenceComparable: boolean }> {
    const key = JSON.stringify(names) + "\n" + source.trim();
    const previous = stableFailures.get(key);
    if (previous) {
      previous.repeats++;
      return { evidenceComparable: false, outcome: { ok: false, errorCode: "duplicate_script",
        error: "Identical failed script. Revise the source before retrying. Previous error: " + previous.outcome.error,
        ...(previous.repeats >= 2 ? { retryExhausted: true } as const : {}) } };
    }
    let encounteredTemporaryError = false;
    let hadToolFailure = false;
    let argumentFailure: Extract<Outcome, { ok: false }> | undefined;
    const result = await executeJavaScript(source, names, async (tool, input, abort) => {
      const response = await invoke(tool, input, abort, id, visible);
      if (!response.ok) {
        hadToolFailure = true;
        if (response.errorCode === "invalid_arguments") argumentFailure ??= response;
        if (response.error.includes("TEMPORARILY_UNAVAILABLE")) encounteredTemporaryError = true;
      }
      return response;
    }, { signal, timeoutMs: budget.sandboxMs, maxCalls: budget.tools });
    const outcome = !result.ok && result.errorCode === "missing_result" && argumentFailure ? argumentFailure : result;
    if (!outcome.ok && outcome.errorCode && !encounteredTemporaryError) stableFailures.set(key, { outcome, repeats: 0 });
    return { outcome, evidenceComparable: !hadToolFailure };
  }

  try {
    if (task.toolset === "support" && !supportFile) {
      ownedSupport = await mkdtemp(join(tmpdir(), "codemodelab-support-"));
      supportFile = join(ownedSupport, "tickets.json");
      await prepareSupportTrial(supportFile, taskId, seed);
    }
    if (task.toolset === "support" && supportFile) {
      startingLedgerLength = readSupportState(supportFile).changes.length;
    }
    for (const domain of toolsets[task.toolset ?? "operations"]) {
      await observe("mcp", "tools/list", { domain }, async () => {
        const client = await connectDomain(domain, seed, latencyMs, catalogSize, task.fault, signal, task.fixture, supportFile);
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
    if (catalog.length !== catalogSize) throw new Error(`Expected ${catalogSize} MCP tools, received ${catalog.length}`);
    const order = new Map(catalog.map(tool => [tool.name, createHash("sha256").update(`${catalogSeed}:${tool.name}`).digest("hex")]));
    catalog.sort((a, b) => order.get(a.name)!.localeCompare(order.get(b.name)!) || a.name.localeCompare(b.name));
    catalogOrderSha256 = createHash("sha256").update(JSON.stringify(catalog.map(tool => tool.name))).digest("hex");
    if (strategy === undefined) {
      const { context, maxOutput } = model.config;
      routing = await observe("routing", "select_strategy", { context, maxOutput }, async () => {
        const schemas = catalog.map(tool => definition(tool.name, describeTool(tool, schemaMode), tool.inputSchema));
        const catalogSchemaBytes = Buffer.byteLength(JSON.stringify(schemas));
        if (dispatchPolicy && (dispatchPolicy !== "refined-read-only"
          || catalog.every(tool => tool.annotations?.readOnlyHint === true))) {
          const schemaBytes = new Map(schemas.map(tool => [
            tool.function.name, Buffer.byteLength(JSON.stringify(tool)),
          ]));
          return chooseShortlistStrategy(routingText, catalog, schemaBytes, catalogSchemaBytes, context, maxOutput,
            dispatchPolicy !== "shortlist");
        }
        return chooseStrategy(routingText, catalogSchemaBytes, context, maxOutput);
      });
      strategy = routing.strategy;
    }
    for (const name of routing?.initiallyRevealed ?? []) revealed.add(name);
    const instruction = [
      "Find the answer using tool results. Submit it by calling submit_answer with the requested fields. The submit_answer call is required for scoring.",
      routing?.initiallyRevealed?.length ? "Call a visible tool when it fits the request. Use search_tools if you need another capability."
        : strategy === "traditional" ? "" : "Use search_tools to reveal a capability before calling it.",
      strategy === "code" ? "Call execute_js with an async function body. Await tools.METHOD(args) and use return to expose the result. Search again when a required method is missing." : "",
    ].filter(Boolean).join(" ");
    const messages: Message[] = [{ role: "system", content: instruction }, { role: "user", content: requestInstruction }];
    if (strategy === "traditional") for (const tool of catalog) revealed.add(tool.name);
    for (let turn = 0; turn < budget.turns; turn++) {
      signal.throwIfAborted();
      const visible = new Set(revealed);
      const available = catalog.filter(tool => visible.has(tool.name));
      const functions = [submit];
      if (strategy !== "traditional") functions.push(searchTool);
      let guestDefinitions = "";
      if (strategy === "code" && available.length) {
        functions.push(executeTool);
        guestDefinitions = `\nRevealed tools:\n${available.map(tool =>
          `await tools.${tool.name}(args). Argument schema ${JSON.stringify(tool.inputSchema)}. ${describeTool(tool, schemaMode)}`).join("\n")}`;
        messages[0] = { role: "system", content: instruction + guestDefinitions };
      }
      if (strategy !== "code") {
        functions.push(...available.map(tool => definition(tool.name, describeTool(tool, schemaMode), tool.inputSchema)));
      }

      const modelEventId = events.length + 1;
      const requestMessages = [...messages];
      const response = await observe("model", "ollama.chat", {
        messages: requestMessages, tools: functions, turn: turn + 1, stage: "orchestration",
        schemaBytes: Buffer.byteLength(JSON.stringify(functions)) + Buffer.byteLength(guestDefinitions),
        intermediateBytes: requestMessages.filter(message => message.role === "tool")
          .reduce((bytes, message) => bytes + Buffer.byteLength(message.content), 0),
      }, () => model.chat(requestMessages, functions, signal));
      signal.throwIfAborted();
      const calls = response.message.tool_calls ?? [];
      if (!calls.length) {
        await finalize(response.message.content, "json_text", turn, modelEventId, response.done_reason);
        break;
      }
      if (calls.length === 1 && calls[0].function.name === "submit_answer") {
        await finalize(calls[0].function.arguments, "native", turn, modelEventId, response.done_reason);
        break;
      }

      messages.push({ role: "assistant", ...response.message });
      const results = await Promise.all(calls.map(async call => {
        const { name, arguments: args } = call.function;
        let result: Outcome;
        let evidenceComparable = false;
        let evidenceKey: unknown = args;
        if (name === "submit_answer") {
          result = { ok: false, error: "Submit the final answer in a standalone call" };
        } else if (name === "search_tools" && strategy !== "traditional") {
          evidenceComparable = true;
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
            const names = available.map(tool => tool.name);
            const execution = await runGuest(input.data.source, names, visible, id);
            evidenceComparable = execution.evidenceComparable && available.every(tool => tool.annotations?.readOnlyHint === true);
            evidenceKey = { source: input.data.source.trim(), names };
            return execution.outcome;
          }, modelEventId);
        } else if (strategy === "code") {
          result = { ok: false, error: "Business tools can only run inside execute_js in Code Mode" };
          await observe("tool_rejected", name, args, async () => result, modelEventId);
        } else {
          result = await invoke(name, args, signal, modelEventId, visible);
          evidenceComparable = available.some(tool => tool.name === name && tool.annotations?.readOnlyHint === true);
        }
        const repeatedAt = result.ok && evidenceComparable
          ? repeatedEvidence?.compare(name, evidenceKey, result.value, turn + 1) : undefined;
        const repeated = repeatedAt !== undefined;
        const content = repeated ? await observe("repeated_result", name, { earlierTurn: repeatedAt, turn: turn + 1 },
          async () => ({
            ok: true, repeated: true,
            guidance: "This returned the same evidence already in the conversation. Use the earlier result to submit the answer, or choose a different operation for missing facts.",
          }), modelEventId) : result;
        const message: Message = { role: "tool", tool_name: name, tool_call_id: call.id, content: JSON.stringify(content) };
        return { message, repeated, repeatExhausted: !result.ok && result.retryExhausted === true };
      }));
      signal.throwIfAborted();
      messages.push(...results.map(result => result.message));
      if (results.every(result => result.repeatExhausted)) {
        outcome = "stalled_retries";
        break;
      }
      roundsWithoutNewResults = results.every(result => result.repeated) ? roundsWithoutNewResults + 1 : 0;
      if (roundsWithoutNewResults >= 2) {
        outcome = "stalled_progress";
        break;
      }
    }
  } catch (error) {
    outcome = cancellation?.aborted ? "cancelled"
      : deadline.aborted ? "timeout"
      : error instanceof OllamaRequestError ? error.kind
      : "execution_error";
    failure = errorText(error);
    if (outcome === "timeout") timeoutStage = events.at(-1)?.kind;
  } finally {
    await Promise.allSettled(clients.map(client => client.close()));
  }

  const answer = evaluate(taskId, seed, submitted);
  let state: ReturnType<typeof checkSupportState> | undefined;
  let writeVerification: z.infer<typeof writeVerificationSchema> | undefined;
  if (task.toolset === "support") {
    try {
      if (supportFile) state = checkSupportState(taskId, seed, readSupportState(supportFile));
    } catch (error) {
      failure ??= "Could not read persisted ticket state. " + errorText(error);
    }
    const status = !state ? "state_unavailable" : !state.exact ? "state_mismatch"
      : verifySupportWorkflow(taskId, seed, recordedSupportCalls(events, true), true) ? "verified" : "verification_missing";
    writeVerification = {
      status,
      changesSinceStart: startingLedgerLength === undefined ? undefined : state?.committed.slice(startingLedgerLength),
    };
    if (outcome === "submitted" && status !== "verified") {
      outcome = "write_unverified";
      failure ??= status === "state_mismatch" ? "The persisted ticket state differs from the requested outcome."
        : status === "verification_missing" ? "The required write and verification sequence is incomplete."
        : "The persisted ticket state could not be verified.";
    } else if (outcome === "submitted" && !answer.exact) {
      outcome = "incorrect_answer";
      failure = "The submitted reply does not match the verified outcome.";
    }
    if (outcome !== "submitted") submitted = undefined;
  }
  if (ownedSupport) await rm(ownedSupport, { recursive: true, force: true });
  return {
    taskId, title: task.title, family: task.family, instruction: requestInstruction, level: task.level, fixture: task.fixture,
    capabilities: task.capabilities, requiredTools: task.requiredTools, fault: task.fault,
    strategy: requestedStrategy, routing, seed, latencyMs, datasetVersion, evaluationDate, toolset: task.toolset ?? "operations",
    catalogSize, loadedCatalogSize: catalog.length, catalogSeed, catalogOrderSha256, schemaMode, progressGuard,
    outcome, failure, timeoutStage, submitted, rawCandidate, answerFormat, ...answer,
    ...(writeVerification ? { answerExact: answer.exact, state, writeVerification, exact: outcome === "submitted" } : {}),
    budget, toolAttempts, durationMs: performance.now() - origin, events,
  };
}
