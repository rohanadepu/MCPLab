import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { isCatalogSize } from "../mcp/catalog.ts";
import type { CatalogSize } from "../mcp/catalog.ts";
import { datasetVersion } from "../mcp/fixtures.ts";
import { Ollama } from "../model/ollama.ts";
import { runEpisode, schemaModes, strategies } from "./experiment.ts";
import type { Strategy } from "./experiment.ts";
import { fixedStrategies } from "./routing.ts";
import { currentModeId, currentRecordingLabel } from "./strategy-names.ts";
import { measure, summarize } from "./measurement.ts";
import type { TrialSummary } from "./measurement.ts";
import { tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";

const unseeded = z.number().int().min(0).max(2 ** 32 - 1);
const taskId = z.custom<TaskId>(value => typeof value === "string" && Object.hasOwn(tasks, value));
const pilotConfig = z.strictObject({
  version: z.literal(1),
  label: z.string().min(1).transform(currentRecordingLabel),
  models: z.array(z.string().min(1)).min(1),
  tasks: z.array(taskId).min(1),
  catalogSizes: z.array(z.custom<CatalogSize>(size => typeof size === "number" && isCatalogSize(size))).min(1),
  seeds: z.array(unseeded).min(1),
  repetitions: z.number().int().min(1).max(10),
  context: z.number().int().min(4096).max(65_536),
  maxOutput: z.number().int().min(128).max(2048),
  latencyMs: z.number().int().min(0).max(10_000),
  schemaMode: z.enum(schemaModes),
  coldStartTask: taskId.optional(),
  progressGuard: z.boolean().optional(),
  strategies: z.array(z.string().transform(currentModeId).pipe(z.enum(strategies))).min(2).max(strategies.length).optional(),
});

type PilotConfig = z.infer<typeof pilotConfig>;
type Trial = Omit<TrialSummary, "outcome" | "exact" | "partial" | "metrics" | "taskId" | "catalogSize"> & {
  taskId: TaskId; catalogSize: CatalogSize; order: number; pairId: string; catalogSeed: number;
};
type ModelDetails = Awaited<ReturnType<Ollama["describe"]>>;
const permutations: Strategy[][] = [
  ["traditional", "search", "code"], ["search", "code", "traditional"], ["code", "traditional", "search"],
  ["traditional", "code", "search"], ["code", "search", "traditional"], ["search", "traditional", "code"],
];

const dispatchOrders: Strategy[][] = [
  ["traditional", "search", "mcp-dispatch", "code"], ["search", "code", "traditional", "mcp-dispatch"],
  ["code", "mcp-dispatch", "search", "traditional"], ["mcp-dispatch", "traditional", "code", "search"],
];

export function createTrialPlan(config: PilotConfig): Trial[] {
  const plan: Trial[] = [];
  let pairNumber = 0;
  const selected = new Set(config.strategies ?? fixedStrategies);
  const orders = selected.has("mcp-dispatch") ? dispatchOrders : permutations;
  const validOrders = orders.map(order => order.filter(strategy => selected.has(strategy)));
  const distinctOrders = [...new Map(validOrders.map(order => [order.join(","), order])).values()];
  for (const model of config.models) {
    function append(
      taskId: TaskId, catalogSize: CatalogSize, seed: number, repetition: number, phase: Trial["phase"],
    ) {
      const pairId = `pair-${++pairNumber}`;
      const order = distinctOrders[(pairNumber - 1) % distinctOrders.length];
      const definition = tasks[taskId];
      for (const [position, strategy] of order.entries()) {
        const id = `trial-${String(plan.length + 1).padStart(4, "0")}`;
        plan.push({ id, model, taskId, catalogSize, seed, repetition, phase, strategy,
          pairId, taskTitle: definition.title, taskFamily: definition.family, taskLevel: definition.level,
          order: position + 1, catalogSeed: (seed + repetition * 737) >>> 0 });
      }
    }

    if (config.coldStartTask) append(config.coldStartTask, config.catalogSizes[0], config.seeds[0], 1, "cold");
    for (let repetition = 1; repetition <= config.repetitions; repetition++) {
      for (const seed of config.seeds) {
        for (const catalogSize of config.catalogSizes) {
          for (const task of config.tasks) append(task, catalogSize, seed, repetition, "warm");
        }
      }
    }
  }
  return plan;
}

function revision() {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    return result.status === 0 ? result.stdout.trim() : null;
  };
  return { commit: git("rev-parse", "HEAD"), dirty: Boolean(git("status", "--porcelain", "--untracked-files=no")) };
}

async function saveJson(path: string, value: unknown, pretty = false) {
  const temporary = path + ".tmp";
  await writeFile(temporary, JSON.stringify(value, null, pretty ? 2 : undefined) + "\n");
  await rename(temporary, path);
}

export async function runPilot(configPath: string, output: string, signal: AbortSignal) {
  const config = pilotConfig.parse(JSON.parse(await readFile(configPath, "utf8")));
  for (const group of [config.models, config.tasks, config.catalogSizes, config.seeds, config.strategies ?? fixedStrategies]) {
    if (new Set<string | number>(group).size !== group.length) throw new Error("Pilot matrix dimensions must contain unique values");
  }
  const trials = createTrialPlan(config);
  const stored: TrialSummary[] = [];
  const models: Record<string, unknown> = {};
  const startedAt = new Date().toISOString();
  const host = {
    cpu: cpus()[0]?.model, cores: cpus().length, totalMemoryBytes: totalmem(),
    platform: platform(), arch: arch(), kernel: release(), node: process.version,
  };
  const source = revision();
  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);
  await mkdir(join(output, "traces"));
  await saveJson(join(output, "plan.json"), { formatVersion: 1, datasetVersion, config, source, host, startedAt, trials }, true);
  console.log(`${config.label}: ${trials.length} planned trials on ${host.cpu}`);

  let warmModel: string | undefined;
  let previousAdapter: Ollama | undefined;
  const descriptions = new Map<string, { details?: ModelDetails; error?: string }>();
  try {
    for (const trial of trials) {
      if (signal.aborted) break;
      const adapter = new Ollama({
        model: trial.model, context: config.context, maxOutput: config.maxOutput,
        samplingSeed: trial.seed, keepAlive: "15m",
      }, process.env.OLLAMA_URL);

      const caseSignal = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
      let residency: Awaited<ReturnType<Ollama["loaded"]>>;
      let setupFailure: string | undefined;
      try {
        if (previousAdapter && previousAdapter.config.model !== trial.model) {
          await previousAdapter.setResidency(0, caseSignal);
          warmModel = undefined;
        }
        previousAdapter = adapter;
        if (!descriptions.has(trial.model)) {
          try {
            const details = await adapter.describe(caseSignal);
            descriptions.set(trial.model, { details });
            const { template, ...metadata } = details;
            models[trial.model] = {
              ...metadata,
              templateSha256: template ? createHash("sha256").update(template).digest("hex") : null,
            };
          } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            descriptions.set(trial.model, { error: detail });
            models[trial.model] = { error: detail };
          }
        }
        const description = descriptions.get(trial.model)!;
        if (description.error) throw new Error(description.error);

        if (trial.phase === "cold") {
          await adapter.setResidency(0, caseSignal);
          if (await adapter.loaded(caseSignal)) throw new Error("The cold-start model is still loaded");
          warmModel = undefined;
        } else {
          if (warmModel !== trial.model) {
            await adapter.setResidency("15m", caseSignal);
            warmModel = trial.model;
          }
          residency = await adapter.loaded(caseSignal);
          if (residency?.context_length !== config.context) {
            throw new Error(`Expected a loaded ${config.context}-token context, received ${residency?.context_length ?? "none"}`);
          }
        }
      } catch (error) {
        setupFailure = error instanceof Error ? error.message : String(error);
      }

      const episode = setupFailure ? null : await runEpisode(adapter, trial.taskId, trial.strategy, {
        seed: trial.seed, latencyMs: config.latencyMs, catalogSize: trial.catalogSize,
        catalogSeed: trial.catalogSeed, schemaMode: config.schemaMode, progressGuard: config.progressGuard, signal,
      });

      const metrics = episode ? measure(episode) : null;
      const summary: TrialSummary = { ...trial, outcome: episode?.outcome ?? "setup_error",
        exact: episode?.exact ?? false, partial: episode?.partial ?? 0, metrics };
      await saveJson(join(output, "traces", `${trial.id}.json`), {
        formatVersion: 1, trial, residency, setupFailure, episode, metrics, model: models[trial.model],
      });
      stored.push(summary);
      await saveJson(join(output, "progress.json"), { planned: trials.length, recorded: stored.length, last: trial.id }, true);
      console.log(`${trial.id} ${trial.model} ${trial.catalogSize} ${trial.strategy} ${trial.taskId}: ${summary.exact ? "exact" : summary.outcome}`);
    }
  } finally {
    await saveJson(join(output, "summary.json"), {
      formatVersion: 1, label: config.label, datasetVersion, source, host, startedAt, endedAt: new Date().toISOString(),
      status: stored.length === trials.length ? "complete" : "interrupted",
      planned: trials.length, recorded: stored.length, models, trials: stored, groups: summarize(stored),
    }, true);
  }
  return { planned: trials.length, recorded: stored.length, strategies: config.strategies ?? fixedStrategies };
}
