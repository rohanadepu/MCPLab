import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  integer, labelModel, labelTask, loadRecording, milliseconds, property, strategies, strategyNames, taskLevels,
} from "./recordings";
import type { Recording, ReplaySource, Strategy, Trace, TraceEvent, Trial } from "./recordings";

type Case = { pairId: string; representative: Trial; trials: Trial[] };
type Facet = "model" | "taskId" | "catalogSize" | "seed" | "phase" | "repetition";

const facetLabels: Record<Facet, string> = {
  model: "Checkpoint", taskId: "Scenario", catalogSize: "Catalog size", seed: "Dataset seed", phase: "Model residency", repetition: "Repetition",
};
const facets: Facet[] = ["model", "taskId", "catalogSize", "seed", "phase", "repetition"];

function facetText(facet: Facet, value: string, trials: Trial[]) {
  if (facet === "model") return labelModel(value);
  if (facet === "taskId") return labelTask(trials, value);
  if (facet === "catalogSize") return value + " tools";
  if (facet === "phase") return value === "cache-reset" ? "Cache reset per attempt" : value === "warm" ? "Warm" : "Cold start";
  return value;
}

const outcomeLabels: Record<string, string> = {
  turn_budget: "Turn budget reached", timeout: "Timed out", setup_error: "Setup failed",
  unstructured_answer: "Invalid answer format", invalid_answer: "Invalid answer format",
  output_limit: "Model output limit reached", stalled_retries: "Repeated failed script",
  stalled_progress: "Repeated tool results", execution_error: "Execution failed",
  context_overflow: "Context overflow", provider_error: "Provider error", cancelled: "Cancelled",
};

function outcome(trial: Trial, measure?: Recording["measure"]) {
  if (trial.exact) return measure === "workflow" ? "Workflow complete" : "Exact match";
  return outcomeLabels[trial.outcome] ?? "Incorrect answer";
}

function groupTrials(trials: Trial[]) {
  const map = new Map<string, Case>();
  for (const trial of trials) {
    const row = map.get(trial.pairId) ?? { pairId: trial.pairId, representative: trial, trials: [] };
    row.trials.push(trial);
    map.set(trial.pairId, row);
  }
  return [...map.values()];
}

function useTrace(source: ReplaySource, trial?: Trial) {
  const [state, setState] = useState<{ id: string; trace?: Trace; error?: string }>();
  useEffect(() => {
    if (!trial) return;
    const controller = new AbortController();
    const id = trial.id;
    loadRecording<Trace>("traces/" + id + ".json", controller.signal, source)
      .then(trace => { if (!controller.signal.aborted) setState({ id, trace }); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ id, error: error instanceof Error ? error.message : "Trace unavailable" });
      });
    return () => controller.abort();
  }, [source, trial]);
  return state?.id === trial?.id ? state : undefined;
}

const eventNames: Record<string, string> = {
  model: "Inference", routing: "Routing decision", mcp: "MCP listing", discovery: "Discovery",
  sandbox: "JavaScript", tool: "Tool call", tool_rejected: "Rejected call", repeated_result: "Repeated evidence",
};

function eventLabel(event: TraceEvent) {
  if (event.kind === "routing") {
    const selected = property(event.output, "strategy");
    if (selected === "traditional" || selected === "search" || selected === "code") return strategyNames[selected];
  }
  if (event.kind !== "model") return event.name;
  if (property(event.input, "stage") === "answer_format") return "Format final answer";
  const turn = property(event.input, "turn");
  return typeof turn === "number" ? "Model turn " + turn : "Model request";
}

function dataLabel(value: unknown): ReactNode {
  return <pre>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>;
}

function Step({ event, cursor, duration, nested }: {
  event: TraceEvent; cursor: number; duration: number; nested: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const elapsed = event.durationMs ?? 0;
  const bad = Boolean(event.error) || property(event.output, "ok") === false;
  const active = cursor >= event.startMs && cursor < event.startMs + elapsed;
  const source = property(event.input, "source");
  const tokens = property(event.output, "prompt_eval_count");
  return <details className={"step" + (nested ? " nested" : "") + (active ? " active" : "")}
    onToggle={toggle => setExpanded(toggle.currentTarget.open)}>
    <summary>
      <span className={"step-glyph " + (bad ? "error" : event.kind)} aria-hidden="true" />
      <span className="step-name"><span>{eventLabel(event)}</span><small>{eventNames[event.kind] ?? event.kind}{bad ? " · error" : ""}</small></span>
      <span className="step-waterline" aria-hidden="true">
        <span style={{ left: Math.min(99, event.startMs / duration * 100) + "%", width: Math.max(2, elapsed / duration * 100) + "%" }} />
      </span>
      <time>{milliseconds(elapsed)}</time>
    </summary>
    {expanded ? <div className="step-detail">
      <div className="step-facts">Starts at {milliseconds(event.startMs)}{typeof tokens === "number" ? " · " + integer.format(tokens) + " input tokens" : ""}</div>
      {typeof source === "string" ? <><h4>Generated JavaScript</h4>{dataLabel(source)}</> : <>
        {event.input === undefined ? null : <><h4>Input</h4>{dataLabel(event.input)}</>}
      </>}
      {event.error ? <p className="error-text">{event.error}</p> : null}
      {event.output === undefined ? null : <><h4>Output</h4>{dataLabel(event.output)}</>}
    </div> : null}
  </details>;
}

function Lane({ chosen, options, onChange, trial, state, cursor, duration, measure }: {
  chosen: Strategy; options: Strategy[]; onChange: (value: Strategy) => void; trial?: Trial;
  state?: ReturnType<typeof useTrace>; cursor: number; duration: number; measure?: Recording["measure"];
}) {
  const metrics = trial?.metrics;
  const episode = state?.trace?.episode;
  const sandboxIds = new Set(episode?.events.filter(event => event.kind === "sandbox").map(event => event.id));
  return <section className={"lane " + chosen} aria-label={strategyNames[chosen] + " timeline"}>
    <header className="lane-head">
      <div className="lane-strategy">
        <span className="strategy-mark" aria-hidden="true" />
        <select aria-label={strategyNames[chosen] + " lane strategy"} value={chosen} onChange={event => onChange(event.target.value as Strategy)}>
          {options.map(id => <option key={id} value={id}>{strategyNames[id]}</option>)}
        </select>
      </div>
      {trial ? <span className={"result " + (trial.exact ? "success" : "failure")}>{outcome(trial, measure)}</span> : null}
    </header>
    <dl className="lane-metrics">
      <div><dt>Model calls</dt><dd>{metrics?.modelCalls ?? "—"}</dd></div>
      <div><dt>Tool calls</dt><dd>{metrics?.underlyingInvocations ?? "—"}</dd></div>
      <div><dt>Total tokens</dt><dd>{metrics?.measured.totalTokens == null ? "—" : integer.format(metrics.measured.totalTokens)}</dd></div>
    </dl>
    {episode?.routing ? <p className="route-decision">
      <strong>{strategyNames[episode.routing.strategy]}</strong> {episode.routing.reason}
    </p> : null}
    <div className="lane-timeline">
      {!trial ? <p className="empty">This pairing has no {strategyNames[chosen]} trace.</p> : null}
      {trial && !state ? <p className="empty">Loading recorded steps…</p> : null}
      {state?.error ? <p className="error-text">{state.error}</p> : null}
      {state?.trace?.setupFailure ? <p className="error-text">{state.trace.setupFailure}</p> : null}
      {episode?.events.filter(event => event.startMs <= cursor).map(event =>
        <Step key={event.id} event={event} cursor={cursor} duration={duration} nested={sandboxIds.has(event.parentId ?? 0)} />
      )}
      {episode && (metrics?.measured.elapsedMs ?? 0) <= cursor ? <details className="answer">
        <summary>Inspect final answer</summary>
        {episode.failure ? <p className="error-text">{episode.failure}</p> : null}
        <h4>Submitted</h4>{dataLabel(episode.submitted ?? "No structured answer submitted")}
        <h4>Expected</h4>{dataLabel(episode.expected)}
      </details> : null}
    </div>
  </section>;
}

export function Replay({ recording, source }: { recording: Recording; source: ReplaySource }) {
  const pairs = groupTrials(recording.trials);
  const defaultPair = pairs.find(pair => pair.representative.phase === "warm" && pair.representative.taskId === "release-commits")
    ?? pairs.find(pair => pair.representative.phase === "warm") ?? pairs[0];
  const options = strategies.filter(id => recording.trials.some(trial => trial.strategy === id));
  const [selection, setSelection] = useState(defaultPair?.pairId);
  const [setupOpen, setSetupOpen] = useState(false);
  const [left, setLeft] = useState<Strategy>(
    options.includes("mcp-dispatch-v3") ? "mcp-dispatch-v3" : options.includes("mcp-dispatch") ? "mcp-dispatch" : options[0] ?? "search",
  );
  const [right, setRight] = useState<Strategy>(options.includes("mcp-dispatch-v3") && options.includes("mcp-dispatch") ? "mcp-dispatch"
    : options.includes("mcp-dispatch") && options.includes("search") ? "search"
    : options.includes("code") ? "code" : options[1] ?? options[0] ?? "code");
  const [position, setPosition] = useState<number | null>(null);
  const playhead = useRef(0);
  const [playing, setPlaying] = useState(false);
  const current = pairs.find(pair => pair.pairId === selection) ?? defaultPair;
  const representative = current?.representative;
  const leftTrial = current?.trials.find(trial => trial.strategy === left);
  const rightTrial = current?.trials.find(trial => trial.strategy === right);
  const leftTrace = useTrace(source, leftTrial);
  const rightTrace = useTrace(source, rightTrial);
  const duration = Math.max(leftTrial?.metrics?.measured.elapsedMs ?? 0, rightTrial?.metrics?.measured.elapsedMs ?? 0, 1);
  const cursor = Math.min(duration, position ?? duration);
  const instruction = leftTrace?.trace?.episode?.instruction ?? rightTrace?.trace?.episode?.instruction;
  const reset = () => { setPlaying(false); setPosition(null); playhead.current = 0; };

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = 0;
    const tick = (tickTime: number) => {
      playhead.current = Math.min(duration, playhead.current + (tickTime - last) * 2.5);
      last = tickTime;
      setPosition(playhead.current);
      if (playhead.current < duration) frame = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration]);

  function choose(facet: Facet, value: string) {
    const score = (candidate: Case) => facets.filter(key => key !== facet
      && String(candidate.representative[key]) === String(representative?.[key])).length;
    const found = pairs.filter(pair => String(pair.representative[facet]) === value)
      .sort((a, b) => score(b) - score(a))[0];
    if (found) { setSelection(found.pairId); reset(); }
  }

  function togglePlayback() {
    if (playing) { setPlaying(false); return; }
    playhead.current = cursor >= duration ? 0 : cursor;
    setPosition(playhead.current);
    setPlaying(true);
  }

  return <div className="replay-grid">
    <aside className="controls" aria-label="Experiment configuration">
      <div className="controls-title">
        <h2>Experiment setup</h2>
        <button type="button" aria-expanded={setupOpen} aria-controls="replay-controls"
          onClick={() => setSetupOpen(!setupOpen)}>{setupOpen ? "Hide settings" : "Show settings"}</button>
        <span>Recorded</span>
      </div>
      <div id="replay-controls" className={"controls-form" + (setupOpen ? " open" : "")}>
      {facets.filter(facet => facet !== "repetition" || new Set(pairs.map(pair => pair.representative.repetition)).size > 1)
        .map(facet => <label className="field" key={facet}>
        {facetLabels[facet]}
        <select value={String(representative?.[facet] ?? "")} onChange={event => choose(facet, event.target.value)}>
          {[...new Set(pairs.map(pair => String(pair.representative[facet])))].map(value =>
            <option key={value} value={value}>{facetText(facet, value, recording.trials)}</option>
          )}
        </select>
      </label>)}
      {recording.settings ? <dl className="recorded-settings">
        <div><dt>Context</dt><dd>{integer.format(recording.settings.context)} tokens</dd></div>
        {recording.settings.latencyMs !== undefined && <div><dt>Latency</dt><dd>{recording.settings.latencyMs} ms added</dd></div>}
        {(representative?.schemaMode ?? recording.settings.schemaMode) && <div><dt>Metadata</dt><dd>{(representative?.schemaMode ?? recording.settings.schemaMode) === "input-output" ? "Input + return" : "Input only"}</dd></div>}
      </dl> : null}
      <footer><span className="source-dot" aria-hidden="true" />{recording.host.cpu ?? "Local hardware"} <span>·</span> Ollama</footer>
      </div>
    </aside>
    <section className="replay" aria-label="Side-by-side execution replay">
      <div className="scenario-title">
        <div><p className="eyebrow">Level {(representative?.taskLevel ?? taskLevels[representative?.taskId ?? ""]) ?? "—"} scenario</p>
          <h2>{representative ? labelTask(recording.trials, representative.taskId) : "Recorded experiment"}</h2></div>
        <div className="playback">
          <button type="button" onClick={togglePlayback} disabled={duration <= 1}>{playing ? "Pause" : position === null || cursor === duration ? "Play replay" : "Resume"}</button>
          <button type="button" className="quiet" onClick={reset}>Reset</button>
        </div>
      </div>
      {instruction ? <p className="scenario-instruction">{instruction}</p> : null}
      <div className="scrub">
        <time>{milliseconds(cursor)}</time>
        <input aria-label="Replay position" type="range" min={0} max={duration} value={cursor}
          onChange={event => { setPlaying(false); playhead.current = Number(event.target.value); setPosition(playhead.current); }} />
        <time>{milliseconds(duration)}</time>
      </div>
      <div className="lanes">
        <Lane chosen={left} options={options} onChange={value => { setLeft(value); reset(); }} trial={leftTrial} state={leftTrace} cursor={cursor} duration={duration} measure={recording.measure} />
        <Lane chosen={right} options={options} onChange={value => { setRight(value); reset(); }} trial={rightTrial} state={rightTrace} cursor={cursor} duration={duration} measure={recording.measure} />
      </div>
    </section>
  </div>;
}
