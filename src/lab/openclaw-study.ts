import { createHash } from "node:crypto";
import { execFile, execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { arch, cpus, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { isCatalogSize } from "../mcp/catalog.ts";
import type { CatalogSize } from "../mcp/catalog.ts";
import { readSupportState } from "../mcp/support-state.ts";
import { prepareSupportTrial } from "./prepare-support-trial.ts";
import { checkSupportState } from "./support-scenarios.ts";
import { toolsets } from "../mcp/domain-tools.ts";
import { Ollama } from "../model/ollama.ts";
import { runEpisode, schemaModes } from "./experiment.ts";
import { parseAnswer } from "./final-answer.ts";
import { comparisonArms, startWire, wireTotals } from "./openclaw-wire.ts";
import type { WireTrial } from "./openclaw-wire.ts";
import { currentModeId } from "./strategy-names.ts";
import { evaluate, tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";
import { workflowPromptStyles } from "./workflow-scenarios.ts";

const runProgram = promisify(execFile);
const currentRequestHeading = "\n\n## Current request\n\n";
const planSchema = z.strictObject({
  checkpoint: z.string().min(1), context: z.number().int().min(4096).max(65536),
  maxOutput: z.number().int().min(128).max(2048),
  resetModelCache: z.boolean().optional(),
  routeFromCurrentRequest: z.boolean().optional(),
  arms: z.array(z.string().transform(currentModeId).pipe(z.enum(comparisonArms))).min(1)
    .refine(values => new Set(values).size === values.length).optional(),
  cases: z.array(z.strictObject({
    task: z.custom<TaskId>(id => typeof id === "string" && Object.hasOwn(tasks, id)),
    catalogSize: z.custom<CatalogSize>(n => typeof n === "number" && isCatalogSize(n)),
    seed: z.number().int().min(0).max(0xffffffff), schemaMode: z.enum(schemaModes),
    promptStyle: z.enum(workflowPromptStyles).optional(),
  })).min(1),
});
type Case = z.infer<typeof planSchema>["cases"][number];
type Arm = WireTrial["arm"];
type OpenClawArm = Extract<Arm, `openclaw-${string}`>;
const labStrategies = {
  "mcp-dispatch": "mcp-dispatch",
  "mcp-dispatch-v2": "mcp-dispatch",
  "mcp-dispatch-v3": "mcp-dispatch",
  "lab-direct": "traditional",
  "lab-search": "search",
  "lab-code": "code",
} as const;
const orders: Arm[][] = [
  ["mcp-dispatch", "openclaw-search", "openclaw-code"],
  ["openclaw-search", "openclaw-code", "mcp-dispatch"],
  ["openclaw-code", "mcp-dispatch", "openclaw-search"],
];
const stateEnv = (state: string, config?: string) => ({
  PATH: dirname(process.execPath) + ":/usr/bin:/bin",
  TMPDIR: state, OPENCLAW_STATE_DIR: state, ...(config ? { OPENCLAW_CONFIG_PATH: config } : {}),
});

async function save(path: string, value: unknown) {
  await writeFile(path + ".tmp", JSON.stringify(value, null, 2) + "\n");
  await rename(path + ".tmp", path);
}

async function studyInstruction(scenario: Case) {
  const task = tasks[scenario.task];
  if (scenario.promptStyle !== "packet") return task.instruction;
  const directory = new URL("../../experiments/workflow-packets/", import.meta.url);
  const sources = [new URL((task.toolset ?? "operations") + "-context.md", directory),
    new URL(scenario.task + ".md", directory)];
  const packet = await Promise.all(sources.map(path => readFile(path, "utf8")));
  return packet.map(text => text.trim()).join("\n\n") + currentRequestHeading + task.instruction;
}

async function openClaw(
  runner: string, scratch: string, id: string, arm: OpenClawArm, scenario: Case,
  config: z.infer<typeof planSchema>, url: string, signal: AbortSignal, instruction: string, supportFile?: string,
) {
  const task = tasks[scenario.task];
  const state = join(scratch, id);
  const workspace = join(state, "workspace");
  await mkdir(workspace, { recursive: true });
  const tap = fileURLToPath(new URL("./openclaw-mcp-tap.ts", import.meta.url));
  const log = join(state, "mcp.jsonl");
  await writeFile(log, "", { flag: "wx" });
  const domains = toolsets[task.toolset ?? "operations"];
  const servers = Object.fromEntries(domains.map(domain => ["lab-" + domain, {
    command: process.execPath,
    args: [tap, log, domain, String(scenario.seed), "0", String(scenario.catalogSize), task.fault ?? "", JSON.stringify(task.fixture ?? {}), supportFile ?? ""],
    approval: domain === "support" ? "approve" : "auto",
  }]));
  const model = config.checkpoint;
  const configPath = join(state, "config.json");
  await save(configPath, {
    agents: { defaults: { model: { primary: "ollama/" + model }, contextInjection: "never", skipBootstrap: true, timeoutSeconds: 90 } },
    models: { mode: "replace", providers: { ollama: {
      api: "ollama", apiKey: "ollama-local", baseUrl: url, timeoutSeconds: 90,
      models: [{ id: model, name: model, input: ["text"], contextTokens: config.context, contextWindow: config.context,
        maxTokens: config.maxOutput, params: { num_ctx: config.context, keep_alive: "15m", seed: scenario.seed, temperature: 0 } }],
    } } },
    plugins: { allow: ["ollama"], slots: { memory: "none" } },
    tools: { allow: domains.map(domain => "lab-" + domain + "__*"), toolSearch: arm === "openclaw-direct" ? false : { mode: "tools" },
      codeMode: { executor: "quickjs" } },
    mcp: { servers },
  });
  const prompt = instruction + "\nUse the MCP records. Return only a JSON object conforming to this schema:\n"
    + JSON.stringify(z.toJSONSchema(task.schema));
  const promptPath = join(state, "prompt.txt");
  await writeFile(promptPath, prompt + "\n");
  let stdout = "";
  let stderr = "";
  let processError: string | undefined;
  try {
    ({ stdout, stderr } = await runProgram(runner, [
      "agent", "exec", "--config", configPath, "--cwd", workspace, "--model", "ollama/" + model, "--thinking", "off",
      "--code-mode", arm === "openclaw-code" ? "code" : "direct", "--timeout", "90", "--json", "--message-file", promptPath,
    ], { env: stateEnv(state, configPath), signal, maxBuffer: 8 * 1024 * 1024 }));
  } catch (error) {
    const failed = error as Error & { stdout?: string; stderr?: string };
    stdout = failed.stdout ?? "";
    stderr = failed.stderr ?? "";
    processError = failed.message.split("\n")[0].split(runner).join("openclaw");
  }
  const parsed = z.looseObject({ final: z.string().nullable().optional(), codeModeEngaged: z.boolean().optional(),
    ok: z.boolean().optional(), status: z.string().optional() }).safeParse(parseAnswer(stdout));
  const envelope = parsed.success ? parsed.data : undefined;
  const calls: { name: string; ok?: boolean }[] = (await readFile(log, "utf8")).trim().split("\n")
    .filter(Boolean).map(line => JSON.parse(line));
  return {
    envelope, processError, stderr: stderr.split(state).join("<trial-state>").slice(-4000),
    modelCompleted: !!envelope && envelope.ok === true,
    submitted: parseAnswer(envelope?.final ?? ""), calls,
  };
}

const [planFile, runnerPath, outputPath, scratchPath] = process.argv.slice(2);
if (!planFile || !runnerPath || !outputPath || !scratchPath) {
  throw new Error("Usage: node src/lab/openclaw-study.ts <plan.json> <openclaw-bin> <new-results-dir> <new-scratch-dir>");
}
const config = planSchema.parse(JSON.parse(await readFile(planFile, "utf8")));
const instructions = await Promise.all(config.cases.map(studyInstruction));
const promptManifest = config.cases.some(scenario => scenario.promptStyle) ? instructions.map(instruction => ({
  bytes: Buffer.byteLength(instruction), words: instruction.trim().split(/\s+/).length,
  sha256: createHash("sha256").update(instruction).digest("hex"),
})) : undefined;
const runner = resolve(runnerPath);
const output = resolve(outputPath);
const scratch = resolve(scratchPath);
const upstream = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
const native = new Ollama({ model: config.checkpoint, context: config.context, maxOutput: config.maxOutput,
  samplingSeed: 0, keepAlive: "15m" }, upstream);

await mkdir(output);
await mkdir(join(output, "traces"));
await mkdir(scratch);
const openClawVersion = execFileSync(runner, ["--version"], { env: stateEnv(scratch), encoding: "utf8" }).trim();
const { template: _template, ...model } = await native.describe(AbortSignal.timeout(10_000));
const host = { cpu: cpus()[0]?.model, totalMemoryBytes: totalmem(), arch: arch(), node: process.version };
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const trials = config.cases.flatMap((scenario, index) => {
  const offset = config.arms ? index % config.arms.length : 0;
  const order = config.arms ? [...config.arms.slice(offset), ...config.arms.slice(0, offset)] : orders[index % orders.length];
  return order.map((arm, position) => ({ ...scenario, arm, position: position + 1, group: index + 1,
    id: "trial-" + String(index * order.length + position + 1).padStart(2, "0") }));
});
const routingPolicySha256 = createHash("sha256").update(await readFile(new URL("./routing.ts", import.meta.url))).digest("hex");
const shortlistPolicySha256 = config.arms?.some(arm => arm === "mcp-dispatch-v2" || arm === "mcp-dispatch-v3")
  ? createHash("sha256").update(await readFile(new URL("./routing-shortlist.ts", import.meta.url))).digest("hex") : undefined;
await save(join(output, "plan.json"), { host, revision, routingPolicySha256, shortlistPolicySha256, model, openClawVersion, config, trials, promptManifest,
  wallMs: 90_000, maxModelRequests: 8 });
const rows = [];
async function warmCheckpoint() {
  await native.setResidency("15m", AbortSignal.timeout(90_000));
  if ((await native.loaded(AbortSignal.timeout(10_000)))?.context_length !== config.context) {
    throw new Error("The checkpoint did not load the requested context");
  }
}

try {
  if (!config.resetModelCache) await warmCheckpoint();
  for (const trial of trials) {
    const instruction = instructions[trial.group - 1];
    const sectionStart = config.routeFromCurrentRequest ? instruction.lastIndexOf(currentRequestHeading) : -1;
    const routingInstruction = sectionStart < 0 ? undefined : instruction.slice(sectionStart + currentRequestHeading.length);
    if (config.resetModelCache) {
      await native.setResidency(0, AbortSignal.timeout(30_000));
      if (await native.loaded(AbortSignal.timeout(10_000))) throw new Error("The previous model state is still loaded");
      await warmCheckpoint();
    }
    const supportFile = tasks[trial.task].toolset === "support" ? join(scratch, trial.id + "-tickets.json") : undefined;
    const interruption = supportFile ? await prepareSupportTrial(supportFile, trial.task, trial.seed) : undefined;
    const started = performance.now();
    const signal = AbortSignal.timeout(90_000);
    const capture: WireTrial = { seed: trial.seed, arm: trial.arm, requests: [], signal };
    const wire = await startWire(upstream, config.checkpoint, config.context, config.maxOutput, capture);
    try {
      let episode: Awaited<ReturnType<typeof runEpisode>> | undefined;
      let external: Awaited<ReturnType<typeof openClaw>> | undefined;
      if (trial.arm === "mcp-dispatch" || trial.arm === "mcp-dispatch-v2" || trial.arm === "mcp-dispatch-v3"
        || trial.arm === "lab-direct" || trial.arm === "lab-search" || trial.arm === "lab-code") {
        const adapter = new Ollama({ ...native.config, samplingSeed: trial.seed }, wire.url);
        episode = await runEpisode(adapter, trial.task, labStrategies[trial.arm], {
          seed: trial.seed, catalogSeed: trial.seed + 737, catalogSize: trial.catalogSize, latencyMs: 0,
          schemaMode: trial.schemaMode, signal, supportFile, userInstruction: instruction, routingInstruction,
          dispatchPolicy: trial.arm === "mcp-dispatch-v3" ? "refined-shortlist" : trial.arm === "mcp-dispatch-v2" ? "shortlist" : undefined,
        });
      } else {
        external = await openClaw(runner, scratch, trial.id, trial.arm, trial, config, wire.url, signal, instruction, supportFile);
        if (capture.block?.startsWith("OpenClaw tried")) throw new Error(capture.block);
        if (external.envelope?.codeModeEngaged !== undefined &&
          external.envelope.codeModeEngaged !== (trial.arm === "openclaw-code")) {
          throw new Error("OpenClaw did not engage the requested execution mode");
        }
        const names = capture.requests[0]?.catalogNames;
        if (trial.arm === "openclaw-direct" && names && (names.includes("tool_search")
          || names.filter(name => name.startsWith("lab-")).length !== trial.catalogSize)) {
          throw new Error("OpenClaw did not expose the complete direct catalog");
        }
      }
      const judged = episode ?? evaluate(trial.task, trial.seed, external?.submitted);
      const state = episode?.state ?? (supportFile ? checkSupportState(trial.task, trial.seed, readSupportState(supportFile)) : undefined);
      const answerExact = (episode?.answerExact ?? judged.exact) && (episode !== undefined || external?.modelCompleted === true);
      const exact = episode?.exact ?? (answerExact && state?.exact !== false);
      const outcome = exact ? "exact" : signal.aborted ? "timeout" : episode
        ? episode.outcome === "submitted" ? "incorrect_answer" : episode.outcome
        : answerExact && state && !state.exact ? "incorrect_state"
        : capture.block ? "turn_budget"
          : capture.requests.some(request => /context length|available context|context window|too many tokens/i.test(request.error ?? "")) ? "context_overflow"
          : external?.modelCompleted ? judged.formatValid ? "incorrect_answer" : "unstructured_answer" : "runner_error";
      const successfulTools = episode ? episode.events.filter(event => event.kind === "tool" &&
        (event.output as { ok?: boolean } | undefined)?.ok).map(event => event.name)
        : external?.calls.filter(call => call.ok).map(call => call.name) ?? [];
      const grounded = tasks[trial.task].requiredTools.every(name => successfulTools.includes(name));
      const result = { trial, exact, answerExact, formatValid: judged.formatValid, state, grounded, outcome, expected: judged.expected,
        prompt: promptManifest?.[trial.group - 1], writeVerification: episode?.writeVerification,
        submitted: episode?.submitted ?? external?.submitted, route: episode?.routing,
        elapsedMs: performance.now() - started, ...wireTotals(capture.requests),
        toolCalls: episode?.toolAttempts ?? external?.calls.filter(call => call.ok === undefined).length,
      };
      await save(join(output, "traces", trial.id + ".json"), { ...result, requestsDetail: capture.requests, interruption, episode, external });
      rows.push(result);
      await save(join(output, "progress.json"), { planned: trials.length, recorded: rows.length });
      console.log(trial.id, trial.arm, trial.task, outcome, result.tokens ?? "missing tokens");
    } finally {
      wire.close();
    }
  }
} finally {
  await save(join(output, "summary.json"), { status: rows.length === trials.length ? "complete" : "interrupted",
    openClawVersion, planned: trials.length, recorded: rows.length, trials: rows });
}
