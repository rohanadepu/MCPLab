import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const trialId = z.string().regex(/^trial-\d{4,}$/);
const header = {
  formatVersion: z.literal(1),
  datasetVersion: z.string(),
  host: z.object({ cpu: z.string().optional() }),
};
const trialIdentity = z.looseObject({ id: trialId });
const count = z.number().int().nonnegative();
const summaryShape = z.object({
  ...header, label: z.string(), status: z.enum(["complete", "interrupted", "recording"]),
  planned: count, recorded: count, trials: z.array(trialIdentity),
});
const planShape = z.object({
  ...header,
  config: z.object({
    label: z.string(),
    context: z.number().int().positive(),
    latencyMs: count,
    schemaMode: z.enum(["input-output", "input-only"]),
  }),
  trials: z.array(trialIdentity),
});
const traceShape = z.object({
  trial: trialIdentity,
  metrics: z.record(z.string(), z.unknown()).nullable(),
  episode: z.object({ exact: z.boolean(), partial: z.number(), outcome: z.string() }).nullable(),
});
const progressShape = z.object({ recorded: count });
const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8")) as unknown;
const fileMissing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

const [source, destination = "apps/web/public/recordings"] = process.argv.slice(2);
if (!source) throw new Error("Usage: pnpm web:recording <pilot-results-dir> [static-export-dir]");
const plan = planShape.parse(await readJson(join(source, "plan.json")));
let summary: z.infer<typeof summaryShape>;
try {
  summary = summaryShape.parse(await readJson(join(source, "summary.json")));
} catch (error) {
  if (!fileMissing(error)) throw error;
  const progress = progressShape.parse(await readJson(join(source, "progress.json")));
  if (progress.recorded > plan.trials.length) throw new Error("Progress exceeds the trial plan");
  const trials = await Promise.all(plan.trials.slice(0, progress.recorded).map(async ({ id }) => {
    const trace = traceShape.parse(await readJson(join(source, "traces", id + ".json")));
    if (trace.trial.id !== id) throw new Error("Trace does not match the plan");
    return { ...trace.trial, outcome: trace.episode?.outcome ?? "setup_error",
      exact: trace.episode?.exact ?? false, partial: trace.episode?.partial ?? 0, metrics: trace.metrics };
  }));
  summary = { formatVersion: 1, label: plan.config.label, datasetVersion: plan.datasetVersion, host: plan.host,
    status: "recording", planned: plan.trials.length, recorded: trials.length, trials };
}
if (summary.recorded !== summary.trials.length || summary.recorded === 0) {
  throw new Error("The pilot export must contain its recorded trials");
}
await mkdir(join(destination, "traces"), { recursive: true });
for (const { id } of summary.trials) {
  await copyFile(join(source, "traces", id + ".json"), join(destination, "traces", id + ".json"));
}
const temporary = join(destination, "summary.json.tmp");
await writeFile(temporary, JSON.stringify({ ...summary, settings: plan.config }) + "\n");
await rename(temporary, join(destination, "summary.json"));
console.log("Exported " + summary.recorded + " recorded trials to " + destination);
