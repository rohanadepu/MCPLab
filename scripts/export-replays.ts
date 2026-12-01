import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Recording, Trace } from "../apps/web/src/recordings.ts";
import { currentModeId } from "../src/lab/strategy-names.ts";

type Identity = {
  id: string;
  group: number;
  task: string;
  seed: number;
  catalogSize: number;
  schemaMode: "input-only" | "input-output";
  arm: string;
};
type Scored = { trial: Identity; completeWorkflow: boolean; outcome: string; tokens: number | null;
  elapsedMs: number; requests: number; toolCalls: number };
type Archived = { trial: Identity; episode: NonNullable<Trace["episode"]> & {
  title: string; family: string; level: number; partial: number; datasetVersion: string;
} };

const bundle = "recordings/m5-final-holdout";
const destination = "apps/web/public/replays/final-holdout";
const unzip = <T,>(path: string): T => JSON.parse(execFileSync("unzip", ["-p", join(bundle, "traces.zip"), path], { encoding: "utf8" }));
const plan = unzip<{ host: Recording["host"]; config: { checkpoint: string; context: number; resetModelCache: boolean };
  trials: Identity[] }>("plan.json");
const report = JSON.parse(await readFile(join(bundle, "report.json"), "utf8")) as { cases: Scored[][] };
const scored = new Map(report.cases.flat().map(row => [row.trial.id, row]));
if (scored.size !== plan.trials.length || !plan.config.resetModelCache) throw new Error("Holdout plan and report differ");

const traces: Trace[] = [];
let datasetVersion = "";
for (const identity of plan.trials) {
  if (!/^trial-\d+$/.test(identity.id)) throw new Error("Invalid holdout trace ID");
  const archived = unzip<Archived>("traces/" + identity.id + ".json");
  const row = scored.get(identity.id);
  if (!row || !isDeepStrictEqual(archived.trial, identity) || !archived.episode?.events.length
    || Object.entries(row.trial).some(([key, value]) => identity[key as keyof Identity] !== value)) {
    throw new Error("Missing source evidence for " + identity.id);
  }
  const arm = currentModeId(identity.arm);
  const strategy = arm === "lab-search" ? "search" : arm;
  if (strategy !== "search" && strategy !== "mcp-dispatch" && strategy !== "mcp-dispatch-v3") throw new Error("Unexpected replay arm " + arm);
  const episode = { ...archived.episode, strategy };
  datasetVersion = episode.datasetVersion;
  traces.push({ trial: {
    id: identity.id, pairId: "pair-" + identity.group, model: plan.config.checkpoint, taskId: identity.task,
    taskTitle: episode.title, taskFamily: episode.family, taskLevel: episode.level, catalogSize: identity.catalogSize,
    seed: identity.seed, repetition: 1, phase: "cache-reset", schemaMode: identity.schemaMode, strategy,
    outcome: row.outcome, exact: row.completeWorkflow, partial: episode.partial,
    metrics: { modelCalls: row.requests, underlyingInvocations: row.toolCalls,
      measured: { totalTokens: row.tokens, elapsedMs: row.elapsedMs } },
  }, episode });
}

const recording: Recording = {
  formatVersion: 1, label: "MCP Dispatch read holdout", datasetVersion, status: "complete", measure: "workflow",
  planned: plan.trials.length, recorded: traces.length, host: plan.host, settings: { context: plan.config.context },
  trials: traces.map(row => row.trial),
};
const write = async (name: string, value: unknown) => {
  const path = join(destination, name);
  const temporary = path + ".tmp";
  await writeFile(temporary, JSON.stringify(value) + "\n");
  await rename(temporary, path);
};
await mkdir(join(destination, "traces"), { recursive: true });
await Promise.all(traces.map(row => write("traces/" + row.trial.id + ".json", row)));
await write("summary.json", recording);
console.log("Exported " + recording.recorded + " holdout replays");
