import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { tasks } from "../src/lab/tasks.ts";
import type { TaskId } from "../src/lab/tasks.ts";
import { currentModeId } from "../src/lab/strategy-names.ts";
import type { BenchmarkCatalog, BenchmarkPanel, BenchmarkStudy, BenchmarkTrial, ModelPanel, ProbePanel } from "../apps/web/src/benchmarkTypes.ts";

type Entry = [file: string, title: string, about: string];
type StudySpec = {
  id: string; folder: string; title: string; category: BenchmarkStudy["category"];
  legacy?: boolean; panels: Entry[]; probes?: boolean;
};

const studies: StudySpec[] = [
  { id: "final-holdout", folder: "m5-final-holdout", title: "Final read holdout", category: "Read", panels: [
    ["report.json", "Frozen-router holdout", "Six new workflows, two seeds per task. Ollama reported zero cached input tokens on all 36 first requests."],
  ] },
  { id: "write-reliability", folder: "m5-write-reliability", title: "Verified write retest", category: "Write", probes: true, panels: [
    ["workflows-report.json", "Matched write workflows", "The larger write panel after adding shared-store isolation and a live completion check."],
    ["faults-report.json", "Matched fault cases", "Version conflicts, promoted drafts, and idempotent comment receipts after the write fix."],
  ] },
  { id: "write-stress", folder: "m5-write-stress", title: "Write stress study", category: "Write", probes: true, panels: [
    ["workflows-report.json", "Larger write workflows", "Approval boundaries, multiple commits, and restart with 100 tools."],
    ["faults-report.json", "Fault injection", "Stale revisions, promoted drafts, and lost or conflicting comment responses."],
  ] },
  { id: "workflows", folder: "m5-workflows", title: "Long handoffs & workflows", category: "Mixed", panels: [
    ["reads-report.json", "Brief and long read requests", "Four workflows with matched concise requests and full handoff packets."],
    ["routing-control-report.json", "Request-scoped routing", "The same long prompts with routing scoped to the current request."],
    ["writes-report.json", "Support handoffs", "Approval checks, lost responses, closeout, and interrupted writes."],
  ] },
  { id: "router", folder: "m5-router-optimization", title: "Router optimization", category: "Mixed", panels: [
    ["breadth-report.json", "New read conditions", "Twenty read conditions comparing the frozen router, the first shortlist, and Search-based MCP."],
    ["refined-report.json", "Refined read replay", "The refined router on the same breadth conditions in a later pass. Open the first pass for its matched baselines."],
    ["cache-report.json", "Prompt-cache control", "The same lookup across three seeds with the model cache cleared before every trial."],
    ["ablation-report.json", "Execution ablation", "Lookup, large catalog discovery, and verbose aggregation across MCP Dispatch and the fixed modes."],
    ["writes-report.json", "Write panel", "Support recovery with the frozen router, the first shortlist, and Fixed Search."],
    ["refined-writes-report.json", "Refined write replay", "The refined router replaying the four write conditions."],
  ] },
  { id: "validation", folder: "m5-validation", title: "Frozen-router validation", category: "Mixed", panels: [
    ["heldout-report.json", "Held-out reads", "Three read scenarios across three seeds and five modes."],
    ["resume-report.json", "Interrupted writes", "Resume a partially committed batch from the stored ticket state."],
    ["direct-report.json", "Full-catalog recovery control", "All MCP schemas available from the start for the same recovery task."],
  ] },
  { id: "openclaw-writes", folder: "m5-openclaw-writes", title: "OpenClaw write comparison", category: "Write", panels: [
    ["report.json", "Full-capability writes", "Create, close and comment, draft deletion, and bulk close with a shared MCP catalog."],
  ] },
  { id: "openclaw", folder: "m5-openclaw-comparison", title: "OpenClaw read comparison", category: "Read", panels: [
    ["report.json", "Cross-host reads", "CodeModeLab and OpenClaw using the same checkpoint and MCP fixtures."],
  ] },
  { id: "model-9b", folder: "m5-9b-retest", title: "Qwen3.5 9B retest", category: "Read", legacy: true, panels: [
    ["workflows.zip", "Workflow retest", "Larger checkpoint on commerce and product analytics workflows."],
    ["discovery.zip", "Discovery pressure", "Lookup and disambiguation with larger catalogs."],
    ["context.zip", "Context control", "Matched comparisons around context pressure."],
  ] },
  { id: "business", folder: "m5-business-study", title: "Commerce & analytics", category: "Read", legacy: true, panels: [
    ["breadth.zip", "Scenario breadth", "Order, inventory, refund, and product analytics tasks."],
    ["seed-catalog.zip", "Seed and catalog controls", "Matched repetitions under different catalog sizes and fixture seeds."],
    ["catalog-control.zip", "Catalog control", "Tool catalog size and disambiguation."],
    ["context.zip", "Context control", "Matched comparisons at different context limits."],
    ["checkpoint.zip", "Checkpoint comparison", "Cross-checkpoint comparisons on the same fixture conditions."],
  ] },
  { id: "mcp-dispatch-pilot", folder: "m5-adaptive-smoke", title: "MCP Dispatch pilot", category: "Read", legacy: true, panels: [
    ["traces.zip", "Four-way smoke panel", "The first MCP Dispatch comparison against Direct, Search, and Code Mode."],
  ] },
  { id: "mcp-dispatch-controls", folder: "m5-adaptive-refined", title: "Early MCP Dispatch controls", category: "Read", legacy: true, panels: [
    ["token-cutoff.zip", "Schema token allowance", "Replayed tasks after changing the upfront schema allowance."],
    ["output-recovery.zip", "Output recovery", "Sandbox result reduction and retry behavior."],
    ["lean-catalog.zip", "Lean schemas", "Input-only schemas on a matched lookup."],
  ] },
  { id: "matched", folder: "m5-matched-study", title: "Search vs. Code controls", category: "Read", legacy: true, panels: [
    ["original-controls.zip", "Original matched controls", "The original matched Search and Code Mode sample."],
    ["repaired-controls.zip", "Repaired controls", "Same conditions after output and timeout handling changes."],
    ["pagination-retest.zip", "Pagination retest", "Recovery from paged results under matched conditions."],
    ["latency-150ms.zip", "Injected latency", "Tool latency fixed at 150 ms across modes."],
    ["progress-guard-off.zip", "Progress guard off", "Repeated result behavior with the guard disabled."],
    ["progress-guard-on.zip", "Progress guard on", "Repeated result behavior with the guard enabled."],
  ] },
];

const nullable = z.number().nullable().optional();
const pilot = z.object({
  recorded: z.number(), status: z.literal("complete"),
  trials: z.array(z.object({
    id: z.string(), pairId: z.string(), taskId: z.string(), taskTitle: z.string().optional(), strategy: z.string(),
    model: z.string(), catalogSize: z.number(), seed: z.number(), phase: z.string(), exact: z.boolean(), outcome: z.string(),
    metrics: z.object({
      modelCalls: nullable, underlyingInvocations: nullable,
      measured: z.object({ totalTokens: nullable, cachedInputTokens: nullable, elapsedMs: nullable }),
    }).nullable(),
  })),
});
const report = z.object({
  model: z.object({ name: z.string() }),
  config: z.object({ context: z.number(), resetModelCache: z.boolean().optional() }),
  cases: z.array(z.array(z.object({
    trial: z.object({ id: z.string(), group: z.number(), task: z.string(), arm: z.string(),
      catalogSize: z.number(), seed: z.number(), promptStyle: z.string().optional() }),
    exact: z.boolean(), fencedExact: z.boolean().optional(), grounded: z.boolean().optional(),
    completeWorkflow: z.boolean().optional(), outcome: z.string(), diagnostic: z.string().optional(),
    state: z.object({ exact: z.boolean() }).optional(), writeWorkflowVerified: z.boolean().optional(),
    route: z.object({ strategy: z.string() }).optional(),
    tokens: nullable, uncachedInputPlusOutput: nullable, elapsedMs: nullable, requests: nullable, toolCalls: nullable,
  }))),
});
const probes = [
  ["staleRevision", "Refresh a stale ticket revision", "Single server"],
  ["draftPromotion", "Preserve a promoted draft", "Single server"],
  ["commentReplayAfterRestart", "Replay a comment after restart", "Single server"],
  ["parallelIdenticalReceipt", "Retry an identical receipt in parallel", "Single server"],
  ["conflictingReceiptAfterRestart", "Reject conflicting receipt payload", "Single server"],
  ["parallelTwoTicketWorkflow", "Commit and verify two tickets", "Single server"],
  ["separateServersStaleRevision", "Reject a stale cross-server revision", "Shared file"],
  ["separateServersDistinctCreates", "Preserve independent creates", "Shared file"],
  ["separateServersParallelCreates", "Preserve simultaneous creates", "Simultaneous"],
  ["separateServersParallelSameReceipt", "Commit a shared receipt once", "Simultaneous"],
  ["separateServersParallelRevision", "Accept one competing revision", "Simultaneous"],
] as const;
const protocol = z.object({ trials: z.number(), scores: z.record(z.string(), z.object({ attempted: z.number(), passed: z.number() })) });

const output = process.argv[2] ?? "apps/web/public/benchmarks/catalog.json";
const root = "recordings";
const repo = "https://github.com/rohanadepu/CodeModeLab";
const json = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, "utf8"));
const archiveJson = (file: string, name: string): unknown =>
  JSON.parse(execFileSync("unzip", ["-p", file, name], { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 }));
const titleOf = (task: string) => tasks[task as TaskId]?.title ?? task.replaceAll("-", " ");
const source = (folder: string, file: string, label: string) => ({
  title: label, url: repo + (file.endsWith(".zip") ? "/raw/main/" : "/blob/main/") + "recordings/" + folder + "/" + file,
});

async function modelPanel(spec: StudySpec, [file, title, description]: Entry): Promise<ModelPanel> {
  const path = join(root, spec.folder, file);
  const id = file.replace(/(?:-report)?.(?:zip|json)$/, "");
  const archive = spec.legacy ? file : existsSync(join(root, spec.folder, id + ".zip")) ? id + ".zip" : "traces.zip";
  const sources = [source(spec.folder, "README.md", "Study notes"), source(spec.folder, spec.legacy ? "report.json" : file, "Scored report"),
    source(spec.folder, archive, "Trace archive")];
  if (spec.id === "final-holdout") sources.unshift({ title: "Replay this holdout", url: "#replay?recording=holdout" });
  if (spec.legacy) {
    const data = pilot.parse(archiveJson(path, "summary.json"));
    const plan = z.object({ config: z.object({ context: z.number().optional() }) }).parse(archiveJson(path, "plan.json"));
    if (data.recorded !== data.trials.length) throw new Error("Incomplete pilot archive " + path);
    const trials = data.trials.map((row): BenchmarkTrial => {
      const metrics = row.metrics?.measured;
      return {
        id: row.id, pair: row.pairId, task: row.taskId, title: row.taskTitle ?? titleOf(row.taskId), mode: currentModeId(row.strategy),
        model: row.model, catalog: row.catalogSize, seed: row.seed, condition: row.phase === "cold" ? "Cold start" : "Warm",
        complete: row.exact, outcome: row.exact ? "exact" : row.outcome === "submitted" ? "incorrect_answer" : row.outcome,
        tokens: metrics?.totalTokens ?? null,
        uncached: metrics?.totalTokens != null && metrics.cachedInputTokens != null
          ? metrics.totalTokens - metrics.cachedInputTokens : null,
        elapsedMs: metrics?.elapsedMs ?? null, requests: row.metrics?.modelCalls ?? null,
        toolCalls: row.metrics?.underlyingInvocations ?? null,
      };
    });
    return { kind: "model", id, title, description, cache: trials.some(row => row.condition === "Cold start")
      ? "Warm and cold starts" : "Warm model", context: plan.config.context, measure: "answer", sources, trials };
  }
  const data = report.parse(await json(path));
  const trials = data.cases.flatMap(group => group.map((row): BenchmarkTrial => ({
    id: row.trial.id, pair: String(row.trial.group), task: row.trial.task, title: titleOf(row.trial.task),
    mode: currentModeId(row.trial.arm).replace(/^lab-/, "").replace(/^direct$/, "traditional"), model: data.model.name,
    catalog: row.trial.catalogSize, seed: row.trial.seed,
    condition: row.trial.promptStyle === "packet" ? "Long handoff" : row.trial.promptStyle === "brief" ? "Brief" : undefined,
    complete: row.completeWorkflow ?? ((row.fencedExact ?? row.exact) && (row.state ? row.writeWorkflowVerified === true : row.grounded === true)),
    outcome: row.diagnostic ?? row.outcome, tokens: row.tokens ?? null, uncached: row.uncachedInputPlusOutput ?? null,
    elapsedMs: row.elapsedMs ?? null, requests: row.requests ?? null, toolCalls: row.toolCalls ?? null, route: row.route?.strategy,
    state: row.state?.exact, verified: row.writeWorkflowVerified,
  })));
  return { kind: "model", id, title, description, cache: data.config.resetModelCache ? "Cache reset per attempt" : "Warm model",
    context: data.config.context, measure: "workflow", sources, trials };
}

async function probePanel(folder: string): Promise<ProbePanel> {
  const file = "protocol-report.json";
  const data = protocol.parse(await json(join(root, folder, file)));
  const checks = probes.flatMap(([key, title, group]) => data.scores[key] ? [{ title, group, ...data.scores[key] }] : []);
  if (checks.reduce((sum, check) => sum + check.attempted, 0) !== data.trials) throw new Error("Unknown probe in " + folder);
  return { kind: "probe", id: "protocol", title: "Direct MCP probes",
    description: "Protocol checks on persisted state and receipt behavior across support-server processes.",
    checks, sources: [source(folder, "README.md", "Study notes"), source(folder, file, "Probe results")] };
}

const catalog: BenchmarkCatalog = { version: 1, studies: [] };
for (const spec of studies) {
  const panels: BenchmarkPanel[] = await Promise.all(spec.panels.map(entry => modelPanel(spec, entry)));
  if (spec.probes) panels.push(await probePanel(spec.folder));
  catalog.studies.push({ id: spec.id, title: spec.title, category: spec.category, panels });
}
await mkdir(dirname(output), { recursive: true });
await writeFile(output + ".tmp", JSON.stringify(catalog) + "\n");
await rename(output + ".tmp", output);
const count = catalog.studies.flatMap(study => study.panels).reduce((total, panel) =>
  total + (panel.kind === "model" ? panel.trials.length : panel.checks.reduce((sum, check) => sum + check.attempted, 0)), 0);
console.log(`Exported ${catalog.studies.length} studies with ${count} archived attempts and probes.`);
