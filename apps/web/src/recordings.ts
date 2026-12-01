import { currentModeId, currentRecordingLabel } from "../../../src/lab/strategy-names";

const fixedStrategies = ["traditional", "search", "code"] as const;
export const strategies = [...fixedStrategies, "mcp-dispatch-v3", "mcp-dispatch", "mcp-dispatch-v2"] as const;
export type Strategy = typeof strategies[number];
export const strategyNames = {
  traditional: "Traditional MCP",
  search: "Search-based MCP",
  code: "Code Mode",
  "mcp-dispatch-v3": "MCP Dispatch",
  "mcp-dispatch": "MCP Dispatch (frozen)",
  "mcp-dispatch-v2": "MCP Dispatch (first shortlist)",
} satisfies Record<Strategy, string>;

export const replaySources = {
  holdout: { title: "MCP Dispatch read holdout", folder: "replays/final-holdout" },
  local: { title: "Local pilot recording", folder: "recordings" },
} as const;
export type ReplaySource = keyof typeof replaySources;

export const taskNames: Record<string, string> = {
  "deployment-status": "Deployment status",
  "release-commits": "Release and commit lookup",
  "failed-deployments": "Failed deployments by service",
  "critical-issue-triage": "Critical issue triage",
  "recurring-timeouts": "Recurring incident timeouts",
};

export const taskLevels: Record<string, number> = {
  "deployment-status": 1, "release-commits": 2, "failed-deployments": 3,
  "critical-issue-triage": 4, "recurring-timeouts": 5,
};

export type Metrics = {
  modelCalls: number;
  underlyingInvocations: number;
  measured: {
    totalTokens: number | null;
    cachedInputTokens?: number | null;
    elapsedMs: number;
  };
};

export type Trial = {
  id: string;
  model: string;
  taskId: string;
  taskTitle?: string;
  taskFamily?: string;
  taskLevel?: number;
  catalogSize: number;
  seed: number;
  repetition: number;
  phase: "warm" | "cold" | "cache-reset";
  schemaMode?: "input-output" | "input-only";
  strategy: Strategy;
  pairId: string;
  outcome: string;
  exact: boolean;
  partial: number;
  metrics: Metrics | null;
};

export type TraceEvent = {
  id: number;
  parentId?: number;
  kind: string;
  name: string;
  startMs: number;
  durationMs?: number;
  input?: unknown;
  output?: unknown;
  error?: string;
};

export type Trace = {
  trial: Trial;
  setupFailure?: string;
  episode: null | {
    instruction: string;
    routing?: { strategy: typeof fixedStrategies[number]; reason: string };
    submitted?: unknown;
    expected: unknown;
    failure?: string;
    events: TraceEvent[];
  };
};

export type Recording = {
  formatVersion: 1;
  label: string;
  datasetVersion: string;
  status: "complete" | "interrupted" | "recording";
  planned: number;
  recorded: number;
  host: { cpu?: string };
  settings?: { context: number; latencyMs?: number; schemaMode?: Trial["schemaMode"] };
  measure?: "workflow" | "answer";
  trials: Trial[];
};

const base = new URL(import.meta.env.BASE_URL, document.baseURI);
export async function loadRecording<T>(path: string, signal: AbortSignal, source: ReplaySource): Promise<T> {
  const response = await fetch(new URL(replaySources[source].folder + "/" + path, base), { signal });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Install a recording export to load this experiment.");
  }
  return response.json();
}

export async function loadRecordingIndex(signal: AbortSignal, source: ReplaySource = "local"): Promise<Recording> {
  type RecordedTrial = Omit<Trial, "strategy"> & { strategy: string };
  const recording = await loadRecording<Omit<Recording, "trials"> & { trials?: RecordedTrial[] }>("summary.json", signal, source);
  return {
    ...recording,
    label: currentRecordingLabel(recording.label),
    trials: (recording.trials ?? []).map(row => {
      const id = currentModeId(row.strategy);
      const strategy = strategies.find(value => value === id);
      if (!strategy) throw new Error("Unknown recorded strategy " + row.strategy);
      return { ...row, strategy };
    }),
  };
}

export function property(value: unknown, key: string) {
  return value && typeof value === "object" ? Reflect.get(value, key) as unknown : undefined;
}

export function labelTask(trials: Trial[], id: string) {
  return trials.find(trial => trial.taskId === id)?.taskTitle ?? taskNames[id]
    ?? id.split("-").map((part, index) => index ? part : part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

export function labelModel(value: string) {
  return value.replace(/^qwen3\.5:(\d+)b-q4_K_M$/, "Qwen3.5 $1B · Q4_K_M");
}

export const integer = new Intl.NumberFormat();
export const milliseconds = (ms: number) => ms < 1_000 ? Math.round(ms) + " ms" : (ms / 1_000).toFixed(2) + " s";
