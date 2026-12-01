import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { dirname } from "node:path";
import { Ollama } from "./model/ollama.ts";
import { runEpisode } from "./lab/experiment.ts";
import { fixedStrategies } from "./lab/routing.ts";
import { tasks } from "./lab/tasks.ts";
import { runPilot } from "./lab/pilot.ts";
import { headToHead, routingReport } from "./lab/head-to-head.ts";
import { isCatalogSize } from "./mcp/catalog.ts";
import type { TaskId } from "./lab/tasks.ts";

const [requestedCommand, taskName = requestedCommand === "smoke" ? "deployment-status" : "release-commits",
  model = "qwen3.5:4b-q4_K_M", output] = process.argv.slice(2);
const command = requestedCommand === "route" || requestedCommand === "toolmode" ? "mcp-dispatch" : requestedCommand;

try {
  if (command === "scenarios") {
    console.log(JSON.stringify(Object.entries(tasks).map(([id, definition]) => ({
      id, title: definition.title, family: definition.family, level: definition.level,
      toolset: definition.toolset ?? "operations",
      capabilities: definition.capabilities, requiredTools: definition.requiredTools, fixture: definition.fixture,
    })), null, 2));
  } else if (command === "head-to-head" || command === "routing-report") {
    const [, source, destination] = process.argv.slice(2);
    if (!source) throw new Error(`Usage: pnpm lab ${command} <recorded-run-dir> [report.json]`);
    const summarize = command === "routing-report" ? routingReport : headToHead;
    const report = JSON.stringify(await summarize(source), null, 2) + "\n";
    if (destination) {
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, report, { flag: "wx" });
      console.log("Wrote " + destination);
    } else console.log(report.trimEnd());
  } else if (command === "pilot") {
    const [, configPath, target] = process.argv.slice(2);
    if (!configPath || !target) throw new Error("Usage: pnpm lab pilot [config.json] [new results directory]");
    const cancellation = new AbortController();
    process.once("SIGINT", () => cancellation.abort());
    process.once("SIGTERM", () => cancellation.abort());
    const result = await runPilot(configPath, target, cancellation.signal);
    console.log(`Recorded ${result.recorded} / ${result.planned} trials`);
    if (cancellation.signal.aborted) process.exitCode = 130;
  } else {
    if (!["smoke", "compare", "mcp-dispatch"].includes(command) || !Object.hasOwn(tasks, taskName)) {
      throw new Error("Usage: pnpm lab <smoke|compare|mcp-dispatch> [deployment-status|release-commits] [ollama-model] [result.json]");
    }
    const seed = Number(process.env.LAB_SEED ?? 7);
    const catalogSize = Number(process.env.LAB_CATALOG_SIZE ?? 10);
    if (!isCatalogSize(catalogSize)) throw new Error("Unsupported LAB_CATALOG_SIZE");
    const routePolicy = process.env.LAB_ROUTING_POLICY ?? "refined";
    if (command === "mcp-dispatch" && !["refined", "frozen"].includes(routePolicy)) {
      throw new Error("LAB_ROUTING_POLICY must be refined or frozen");
    }
    const latencyMs = Number(process.env.LAB_LATENCY_MS ?? 0);
    if (!Number.isInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) throw new Error("Invalid unsigned LAB_SEED");
    if (!Number.isInteger(latencyMs) || latencyMs < 0 || latencyMs > 10_000) throw new Error("Invalid LAB_LATENCY_MS");
    const adapter = new Ollama({
      model, context: 16_384, maxOutput: 768, samplingSeed: seed, keepAlive: "5m",
    }, process.env.OLLAMA_URL);
    const startedAt = new Date().toISOString();
    const { template, ...metadata } = await adapter.describe(AbortSignal.timeout(10_000));
    const episodes = [];
    const selected = command === "mcp-dispatch" ? ["mcp-dispatch"] as const
      : command === "smoke" ? ["traditional"] as const : fixedStrategies;
    for (const strategy of selected) {
      episodes.push(await runEpisode(adapter, taskName as TaskId, strategy, {
        seed, latencyMs, catalogSize,
        dispatchPolicy: command === "mcp-dispatch" && routePolicy === "refined" ? "refined-read-only" : undefined,
      }));
    }
    const loaded = await adapter.loaded(AbortSignal.timeout(10_000)).catch(() => undefined);
    const record = {
      formatVersion: 1, kind: "development-smoke", startedAt,
      hardware: { cpu: cpus()[0]?.model, totalMemoryBytes: totalmem(), platform: platform(), arch: arch(), kernel: release() },
      model: { ...metadata, templateSha256: template ? createHash("sha256").update(template).digest("hex") : undefined, loaded },
      episodes,
    };
    if (output) {
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
    }
    console.log(JSON.stringify(episodes.map(({ strategy, outcome, exact, toolAttempts, failure, events, routing, writeVerification }) => ({
      strategy, routing, outcome, exact, toolAttempts, failure, writeVerification,
      modelCalls: events.filter(event => event.kind === "model").length,
    })), null, 2));
    if (episodes.some(episode => !episode.exact)) process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
