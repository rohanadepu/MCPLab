import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";

const id = z.string().regex(/^trial-\d{4,}$/);
const trialShape = z.object({
  id, pairId: z.string(), model: z.string(), taskId: z.string(), taskTitle: z.string().optional(),
  taskFamily: z.string().optional(), seed: z.number(), catalogSize: z.number(),
  phase: z.enum(["warm", "cold"]), repetition: z.number(), strategy: z.enum(["traditional", "search", "code"]),
});
type Identity = z.infer<typeof trialShape>;

const traceShape = z.object({
  trial: trialShape,
  episode: z.object({ exact: z.boolean(), outcome: z.string() }).nullable(),
  metrics: z.object({
    modelCalls: z.number(), sandboxErrors: z.number(), underlyingInvocations: z.number(),
    measured: z.object({ totalTokens: z.number().nullable(), elapsedMs: z.number() }),
  }).nullable(),
});
type Trace = z.infer<typeof traceShape>;
type Pair = { search: Trace; code: Trace };

async function readJson(directory: string, path: string): Promise<unknown> {
  return JSON.parse(await readFile(join(directory, path), "utf8"));
}

function delta(pairs: Pair[], get: (trace: Trace) => number | null | undefined) {
  const values = pairs.flatMap(pair => {
    const search = get(pair.search);
    const code = get(pair.code);
    return search == null || code == null ? [] : [search - code];
  }).sort((a, b) => a - b);
  const n = values.length;
  return { n, median: n ? (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2 : null };
}

function outcome(row: Trace) {
  if (row.episode?.exact) return "exact";
  const status = row.episode?.outcome;
  return status === "submitted" ? "incorrect_answer" : status ?? "setup_error";
}

function outcomes(pairs: Pair[], arm: keyof Pair) {
  const counts: Record<string, number> = {};
  for (const pair of pairs) {
    const key = outcome(pair[arm]);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function pairedCosts(pairs: Pair[]) {
  return {
    reportedTokens: delta(pairs, row => row.metrics?.measured.totalTokens),
    elapsedMs: delta(pairs, row => row.metrics?.measured.elapsedMs),
    modelCalls: delta(pairs, row => row.metrics?.modelCalls),
    underlyingInvocations: delta(pairs, row => row.metrics?.underlyingInvocations),
  };
}

function statistics(pairs: Pair[]) {
  const counts = { bothExact: 0, searchOnlyExact: 0, codeOnlyExact: 0, neitherExact: 0 };
  for (const { search, code } of pairs) {
    if (search.episode?.exact) counts[code.episode?.exact ? "bothExact" : "searchOnlyExact"]++;
    else counts[code.episode?.exact ? "codeOnlyExact" : "neitherExact"]++;
  }
  return {
    pairs: pairs.length, ...counts,
    searchExactRate: pairs.length ? (counts.bothExact + counts.searchOnlyExact) / pairs.length : null,
    codeExactRate: pairs.length ? (counts.bothExact + counts.codeOnlyExact) / pairs.length : null,
    searchMinusCodePercentagePoints: pairs.length ? (counts.searchOnlyExact - counts.codeOnlyExact) / pairs.length * 100 : null,
    searchOutcomes: outcomes(pairs, "search"), codeOutcomes: outcomes(pairs, "code"),
    pairsWhereCodeEncounteredSandboxErrors: pairs.filter(pair => (pair.code.metrics?.sandboxErrors ?? 0) > 0).length,
    pairedSearchMinusCode: pairedCosts(pairs),
    pairedSearchMinusCodeWhenBothExact: pairedCosts(pairs.filter(pair => pair.search.episode?.exact && pair.code.episode?.exact)),
  };
}

function groups(pairs: Pair[], key: (pair: Pair) => string) {
  const grouped = new Map<string, Pair[]>();
  for (const pair of pairs) {
    const group = key(pair);
    const rows = grouped.get(group) ?? [];
    rows.push(pair);
    grouped.set(group, rows);
  }
  return [...grouped].map(([group, included]) => ({ group, ...statistics(included) }));
}

function identifier(trial: Identity) {
  return JSON.stringify([trial.model, trial.taskId, trial.catalogSize, trial.seed, trial.phase, trial.repetition]);
}

export async function headToHead(directory: string) {
  const plan = z.object({ trials: z.array(trialShape) }).parse(await readJson(directory, "plan.json"));
  const progress = z.object({
    recorded: z.number().int().nonnegative(),
  }).parse(await readJson(directory, "progress.json"));
  if (progress.recorded > plan.trials.length) throw new Error("Run progress exceeds the plan");

  const entries = new Map<string, Partial<Pair>>();
  const available = plan.trials.slice(0, progress.recorded).filter(trial => trial.strategy !== "traditional");
  for (const trial of available) {
    const trace = traceShape.parse(await readJson(directory, "traces/" + trial.id + ".json"));
    if (trial.id !== trace.trial.id || trial.strategy !== trace.trial.strategy
      || trial.pairId !== trace.trial.pairId || identifier(trial) !== identifier(trace.trial)) {
      throw new Error("Trace identity differs from the trial plan for " + trial.id);
    }
    const pair = entries.get(trial.pairId) ?? {};
    const strategy = trial.strategy as keyof Pair;
    if (pair[strategy]) throw new Error("Duplicate strategy in " + trial.pairId);
    pair[strategy] = trace;
    entries.set(trial.pairId, pair);
  }

  const pairs: Pair[] = [];
  for (const { search, code } of entries.values()) {
    if (!search || !code) continue;
    if (identifier(search.trial) !== identifier(code.trial)) throw new Error("Mismatched pair " + search.trial.pairId);
    pairs.push({ search, code });
  }
  const warm = pairs.filter(pair => pair.search.trial.phase === "warm");
  const cold = pairs.filter(pair => pair.search.trial.phase === "cold");
  return {
    formatVersion: 1,
    plannedTrials: plan.trials.length, recordedTrials: progress.recorded,
    openPairs: entries.size - pairs.length,
    warm: statistics(warm), cold: statistics(cold),
    warmByModel: groups(warm, pair => pair.search.trial.model),
    warmByCatalog: groups(warm, pair => String(pair.search.trial.catalogSize)),
    warmByFamily: groups(warm, pair => pair.search.trial.taskFamily
      ?? tasks[pair.search.trial.taskId as TaskId]?.family ?? "Unclassified"),
    warmByScenario: groups(warm, pair => pair.search.trial.taskId),
    matches: pairs.map(pair => ({
      pairId: pair.search.trial.pairId,
      model: pair.search.trial.model, taskId: pair.search.trial.taskId, catalogSize: pair.search.trial.catalogSize,
      seed: pair.search.trial.seed, repetition: pair.search.trial.repetition, phase: pair.search.trial.phase,
      search: { trial: pair.search.trial.id, outcome: outcome(pair.search) },
      code: { trial: pair.code.trial.id, outcome: outcome(pair.code) },
    })),
  };
}
