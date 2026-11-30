export const strategies = ["traditional", "search", "code", "adaptive"] as const;
export type Strategy = typeof strategies[number];
export const strategyNames = {
  traditional: "Traditional MCP",
  search: "Search-based MCP",
  code: "Code Mode",
  adaptive: "Adaptive routing",
} satisfies Record<Strategy, string>;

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
  sandboxExecutions: number;
  sandboxErrors: number;
  discoveryCalls: number;
  faultRecovered: boolean;
  measured: {
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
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
  phase: "warm" | "cold";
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
    routing?: { strategy: Exclude<Strategy, "adaptive">; reason: string };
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
  settings?: { context: number; latencyMs: number; schemaMode: "input-output" | "input-only" };
  trials: Trial[];
};

const base = new URL(import.meta.env.BASE_URL, document.baseURI);
export async function loadRecording<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(new URL("recordings/" + path, base), { signal });
  if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Install a recording export to load this experiment.");
  }
  return response.json();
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
