import type { Event, runEpisode, Strategy } from "./experiment.ts";

type Episode = Awaited<ReturnType<typeof runEpisode>>;

function property(value: unknown, key: string): unknown {
  return value && typeof value === "object" ? Reflect.get(value, key) : undefined;
}

function counter(value: unknown, key: string) {
  const count = property(value, key);
  return typeof count === "number" ? count : undefined;
}

function total(events: Event[], key: string) {
  const counts = events.map(event => counter(event.output, key));
  return counts.some(value => value === undefined) ? null : counts.reduce<number>((sum, value) => sum + value!, 0);
}

function estimatedTokens(bytes: number) {
  return Math.ceil(bytes / 4);
}

function invocationKey(event: Event) {
  const args = event.input && typeof event.input === "object"
    ? Object.entries(event.input).sort(([first], [second]) => first.localeCompare(second))
    : event.input;
  return JSON.stringify([event.name, args]);
}

export function measure(episode: Episode) {
  const model = episode.events.filter(event => event.kind === "model");
  const api = episode.events.filter(event => event.brokered);
  const sandbox = episode.events.filter(event => event.kind === "sandbox");
  const listing = episode.events.filter(event => event.kind === "mcp");
  const discovery = episode.events.filter(event => event.kind === "discovery");
  const duration = (events: Event[]) => events.reduce((sum, event) => sum + (event.durationMs ?? 0), 0);
  const inputTokens = total(model, "prompt_eval_count");
  const outputTokens = total(model, "eval_count");
  const modelRuntimeNs = total(model, "total_duration");
  const modelLoadNs = total(model, "load_duration");
  const schemaBytes = model.reduce((sum, event) => sum + (counter(event.input, "schemaBytes") ?? 0), 0);
  const intermediateBytes = model.reduce((sum, event) => sum + (counter(event.input, "intermediateBytes") ?? 0), 0);
  const transient = api.find(event => String(property(event.output, "error")).includes("TEMPORARILY_UNAVAILABLE"));
  const recovered = transient !== undefined && api.some(event =>
    event.id > transient.id && property(event.output, "ok") === true && invocationKey(event) === invocationKey(transient));
  const scored = new Set(episode.requiredTools);

  return {
    modelCalls: model.length,
    underlyingInvocations: api.length,
    discoveryCalls: discovery.length,
    sandboxExecutions: sandbox.length,
    rejectedCalls: episode.events.filter(event =>
      event.kind === "tool_rejected" || (event.kind === "tool" && !event.brokered)).length,
    unexpectedToolSelections: api.filter(event => !scored.has(event.name)).length,
    invalidArguments: api.filter(event => /invalid (arguments|parameters|params)|validation|input (schema|validation)/i
      .test(String(property(event.output, "error")))).length,
    apiErrors: api.filter(event => property(event.output, "ok") === false).length,
    sandboxErrors: sandbox.filter(event => event.error || property(event.output, "ok") === false).length,
    malformedAnswer: ["unstructured_answer", "invalid_answer"].includes(episode.outcome)
      || (episode.outcome === "submitted" && !episode.formatValid),
    answerFormat: episode.answerFormat,
    formatRepairCalls: model.filter(event => property(event.input, "stage") === "answer_format").length,
    duplicateScripts: sandbox.filter(event => property(event.output, "errorCode") === "duplicate_script").length,
    repeatedResults: episode.events.filter(event => event.kind === "repeated_result").length,
    timeoutStage: episode.timeoutStage,
    faultEncountered: transient !== undefined,
    faultRecovered: recovered,
    exactAfterRecovery: recovered && episode.exact,
    measured: {
      inputTokens, outputTokens,
      totalTokens: inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null,
      cachedInputTokens: total(model, "prompt_eval_cached_count"),
      modelLoadMs: modelLoadNs === null ? null : modelLoadNs / 1e6,
      modelRuntimeMs: modelRuntimeNs === null ? null : modelRuntimeNs / 1e6,
      modelInferenceMs: modelRuntimeNs === null || modelLoadNs === null ? null : (modelRuntimeNs - modelLoadNs) / 1e6,
      modelRequestMs: duration(model),
      mcpListingMs: duration(listing),
      toolRequestSpanTotalMs: duration(api),
      sandboxSpanTotalMs: duration(sandbox),
      routingMs: duration(episode.events.filter(event => event.kind === "routing")),
      elapsedMs: episode.durationMs,
      schemaBytes, intermediateBytes,
    },
    estimates: {
      method: "ceil(serialized UTF-8 bytes / 4)",
      schemaTokens: estimatedTokens(schemaBytes),
      intermediateTokens: estimatedTokens(intermediateBytes),
    },
  };
}

export type TrialSummary = {
  id: string; model: string; taskId: string; strategy: Strategy; catalogSize: number; pairId: string;
  taskTitle?: string; taskFamily?: string; taskLevel?: number;
  phase: "warm" | "cold"; seed: number; repetition: number; outcome: string;
  exact: boolean; partial: number; metrics: ReturnType<typeof measure> | null;
};

function distribution(values: number[]) {
  if (!values.length) return { n: 0, mean: null, median: null, min: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return {
    n, mean: sorted.reduce((sum, value) => sum + value, 0) / n,
    median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    min: sorted[0], max: sorted[n - 1],
  };
}

export function summarize(trials: TrialSummary[]) {
  const groups = new Map<string, TrialSummary[]>();
  for (const trial of trials) {
    const key = JSON.stringify([trial.model, trial.phase, trial.catalogSize, trial.strategy]);
    const group = groups.get(key) ?? [];
    group.push(trial);
    groups.set(key, group);
  }
  return [...groups.values()].map(group => {
    const { model, phase, catalogSize, strategy } = group[0];
    const measured = group.flatMap(trial => trial.metrics ? [trial.metrics] : []);
    const failures: Record<string, number> = {};
    for (const trial of group) {
      if (trial.exact) continue;
      const outcome = trial.outcome === "submitted" ? "incorrect_answer" : trial.outcome;
      failures[outcome] = (failures[outcome] ?? 0) + 1;
    }
    return {
      model, phase, catalogSize, strategy, n: group.length,
      exact: group.filter(trial => trial.exact).length,
      meanPartial: group.reduce((sum, trial) => sum + trial.partial, 0) / group.length,
      failures,
      elapsedMs: distribution(measured.map(value => value.measured.elapsedMs)),
      reportedTokens: distribution(measured.flatMap(value => value.measured.totalTokens ?? [])),
      modelCalls: distribution(measured.map(value => value.modelCalls)),
      underlyingInvocations: distribution(measured.map(value => value.underlyingInvocations)),
    };
  });
}
