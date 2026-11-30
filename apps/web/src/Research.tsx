import { useState } from "react";
import { integer, labelModel, labelTask, milliseconds, strategies, strategyNames } from "./recordings";
import type { Recording, Strategy, Trial } from "./recordings";

const measures = {
  accuracy: "Exact match",
  tokens: "Reported tokens",
  latency: "Elapsed time",
  turns: "Model calls",
  sandbox: "Code failure rate",
} as const;
type Measure = keyof typeof measures;
type Pivot = "catalogSize" | "taskId" | "model";

const percent = (value: number) => Math.round(value * 100) + "%";
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
function median(values: number[]) {
  const ordered = [...values].sort((a, b) => a - b);
  const n = ordered.length;
  return (ordered[Math.floor((n - 1) / 2)] + ordered[Math.floor(n / 2)]) / 2;
}

function groupMeasure(rows: Trial[], metric: Measure): { value: number; n: number } | null {
  if (metric === "accuracy") return rows.length ? { value: average(rows.map(run => Number(run.exact))), n: rows.length } : null;
  if (metric === "sandbox") {
    const scoped = rows.filter(run => run.strategy === "code" && run.metrics && run.metrics.sandboxExecutions > 0);
    return scoped.length ? {
      value: average(scoped.map(run => Number((run.metrics?.sandboxErrors ?? 0) > 0))), n: scoped.length,
    } : null;
  }
  const samples = rows.flatMap(run => {
    if (!run.metrics) return [];
    const metricValue = metric === "turns" ? run.metrics.modelCalls
      : metric === "latency" ? run.metrics.measured.elapsedMs : run.metrics.measured.totalTokens;
    return metricValue === null ? [] : [metricValue];
  });
  return samples.length ? { value: median(samples), n: samples.length } : null;
}

function metricText(metric: Measure, value: number) {
  if (metric === "accuracy" || metric === "sandbox") return percent(value);
  if (metric === "latency") return milliseconds(value);
  return metric === "turns" ? Number(value.toFixed(1)).toString() : integer.format(Math.round(value));
}

function resultLabel(key: Pivot, value: string, trials: Trial[]) {
  if (key === "model") return labelModel(value);
  if (key === "taskId") return labelTask(trials, value);
  return value + " tools";
}

export function Benchmarks({ recording }: { recording: Recording }) {
  const [model, setModel] = useState("");
  const [task, setTask] = useState("");
  const [catalog, setCatalog] = useState("");
  const [phase, setPhase] = useState<Trial["phase"]>("warm");
  const [strategy, setStrategy] = useState<Strategy | "">("");
  const [metric, setMetric] = useState<Measure>("accuracy");
  const [pivot, setPivot] = useState<Pivot>("catalogSize");
  const list = recording.trials;
  const available = strategies.filter(id => list.some(trial => trial.strategy === id));
  const filtered = list.filter(run => run.phase === phase && (!model || run.model === model)
    && (!task || run.taskId === task) && (!catalog || String(run.catalogSize) === catalog) && (!strategy || run.strategy === strategy));
  const values = [...new Set(filtered.map(run => String(run[pivot])))];
  if (pivot === "catalogSize") values.sort((a, b) => Number(a) - Number(b));
  const displayed = available.filter(value => (!strategy || value === strategy) && (metric !== "sandbox" || value === "code" || value === "adaptive"));
  const data = values.map(value => ({
    value,
    series: displayed.map(id => ({ id, sample: groupMeasure(filtered.filter(run => String(run[pivot]) === value && run.strategy === id), metric) })),
  }));
  const max = metric === "accuracy" || metric === "sandbox" ? 1
    : Math.max(1, ...data.flatMap(row => row.series.map(series => series.sample?.value ?? 0)));
  const onMetric = (selected: Measure) => {
    setMetric(selected);
    setPivot(selected === "latency" || selected === "turns" ? "taskId" : selected === "sandbox" ? "model" : "catalogSize");
  };
  return <div className="research-page">
    <div className="research-filters">
      <label className="field">Checkpoint<select value={model} onChange={event => setModel(event.target.value)}>
        <option value="">All checkpoints</option>
        {[...new Set(list.map(run => run.model))].map(id => <option key={id} value={id}>{labelModel(id)}</option>)}
      </select></label>
      <label className="field">Scenario<select value={task} onChange={event => setTask(event.target.value)}>
        <option value="">All scenarios</option>
        {[...new Set(list.map(run => run.taskId))].map(id => <option key={id} value={id}>{labelTask(list, id)}</option>)}
      </select></label>
      <label className="field">Tool catalog<select value={catalog} onChange={event => setCatalog(event.target.value)}>
        <option value="">All sizes</option>
        {[...new Set(list.map(run => run.catalogSize))].sort((a, b) => a - b).map(size =>
          <option key={size} value={size}>{size} tools</option>)}
      </select></label>
      <label className="field">Strategy<select value={strategy} onChange={event => setStrategy(event.target.value as Strategy | "")}>
        <option value="">All strategies</option>
        {available.map(id => <option key={id} value={id}>{strategyNames[id]}</option>)}
      </select></label>
      <label className="field">Residency<select value={phase} onChange={event => setPhase(event.target.value as Trial["phase"])}>
        <option value="warm">Warm</option><option value="cold">Cold start</option>
      </select></label>
    </div>
    <div className="chart">
      <header>
        <div>
          <h2>Performance across matched trials</h2>
          <p>{filtered.length} recorded {filtered.length === 1 ? "trial" : "trials"} in this selection</p>
        </div>
        <label className="field">Group by<select value={pivot} onChange={event => setPivot(event.target.value as Pivot)}>
          <option value="catalogSize">Catalog size</option><option value="taskId">Scenario</option><option value="model">Checkpoint</option>
        </select></label>
      </header>
      <div className="metric-tabs" aria-label="Benchmark metric">
        {Object.entries(measures).map(([key, label]) =>
          <button key={key} type="button" aria-pressed={metric === key} onClick={() => onMetric(key as Measure)}>{label}</button>)}
      </div>
      <p className="chart-note">{metric === "accuracy"
        ? "Share of attempts with an exact structured answer. Failures remain in the denominator."
        : metric === "sandbox" ? "Share of attempts that encountered at least one sandbox error, among attempts that entered the sandbox."
        : "Median across trials with measurements available for this metric."}</p>
      {data.length === 0 || displayed.length === 0 ? <p className="empty">No recorded trials match this selection.</p> : data.map(row =>
        <div className="chart-group" key={row.value}>
          <h3>{resultLabel(pivot, row.value, list)}</h3>
          {row.series.map(series => <div className={"bar-row " + series.id} key={series.id}>
            <span>{strategyNames[series.id]}</span>
            <div className="bar-track" aria-hidden="true"><span style={{ width: (series.sample?.value ?? 0) / max * 100 + "%" }} /></div>
            <strong>{series.sample ? metricText(metric, series.sample.value) : "—"}</strong>
            <small>{series.sample ? "n=" + series.sample.n : "Unavailable"}</small>
          </div>)}
        </div>
      )}
    </div>
    <div className="chart tradeoff">
      <h2>Accuracy and efficiency</h2>
      <p>Paired outcomes for the current selection. Token medians use trials with complete usage.</p>
      <div className="table-scroll"><table><thead><tr><th>Strategy</th><th>Exact matches</th><th>Median tokens</th><th>Median time</th></tr></thead>
        <tbody>{available.filter(id => !strategy || id === strategy).map(id => {
          const rows = filtered.filter(run => run.strategy === id);
          const tokens = groupMeasure(rows, "tokens");
          const latency = groupMeasure(rows, "latency");
          return <tr key={id}><th scope="row">{strategyNames[id]}</th>
            <td>{rows.filter(row => row.exact).length} / {rows.length}</td>
            <td>{tokens ? metricText("tokens", tokens.value) : "—"}</td>
            <td>{latency ? metricText("latency", latency.value) : "—"}</td></tr>;
        })}</tbody>
      </table></div>
    </div>
  </div>;
}

const architecture = [
  { id: "traditional", title: "Traditional MCP", steps: ["List catalog", "Choose typed tool", "Read each result", "Submit answer"],
    detail: "The model receives every operation schema on each turn. It can request independent operations together. Dependent operations require the model to inspect a previous result first." },
  { id: "search", title: "Progressive discovery", steps: ["Search by intent", "Reveal matching schemas", "Call typed tools", "Submit answer"],
    detail: "The host indexes the same catalog and reveals metadata on demand. Search adds a model-visible step and can miss relevant tools when names and descriptions overlap." },
  { id: "code", title: "Code Mode", steps: ["Search by intent", "Write JavaScript", "Run sandboxed calls", "Submit answer"],
    detail: "The model receives signatures derived from the same schemas. Its program can branch, paginate, call operations concurrently, and return a smaller result. The runner counts every underlying MCP operation." },
];

export function Architecture() {
  return <div className="research-page">
    <div className="architecture-list">{architecture.map(item =>
      <article className={"architecture-row " + item.id} key={item.id}>
        <div><span className="strategy-mark" aria-hidden="true" /><h2>{item.title}</h2><p>{item.detail}</p></div>
        <ol aria-label={item.title + " workflow"}>{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
      </article>
    )}</div>
    <section className="method-note">
      <h2>Adaptive hybrid</h2>
      <p>The adaptive router uses the task and catalog size to choose an execution mode before the first model request. Replay shows the selected mode and the reason for the choice.</p>
    </section>
  </div>;
}

export function Findings({ recording }: { recording: Recording }) {
  const warm = recording.trials.filter(trial => trial.phase === "warm");
  const overflow = warm.filter(trial => trial.outcome === "context_overflow").length;
  const partialOrExact = warm.filter(trial => trial.partial > 0).length;
  const available = strategies.filter(id => warm.some(trial => trial.strategy === id));
  const catalogs = [...new Set(warm.map(trial => trial.catalogSize))].sort((a, b) => a - b);
  const codeRuns = warm.filter(trial => trial.strategy === "code" && (trial.metrics?.sandboxExecutions ?? 0) > 0);
  const codeErrors = codeRuns.filter(trial => (trial.metrics?.sandboxErrors ?? 0) > 0).length;
  return <article className="research-page findings">
    <div className="findings-lead">
      <p className="eyebrow">{recording.datasetVersion}</p>
      <h2>When does JavaScript orchestration help a small local model?</h2>
      <p>Test whether batching dependent work and returning compact intermediate results saves model turns or tokens. Compare that benefit with the cost of discovery, code generation, and retries.</p>
    </div>
    <div className="findings-stats">
      <div><strong>{warm.length}</strong><span>Warm attempts</span></div>
      <div><strong>{overflow}</strong><span>Context overflows</span></div>
      <div><strong>{partialOrExact}</strong><span>At least partial credit</span></div>
    </div>
    <section className="method-note">
      <h2>Observed outcomes</h2>
      <p>Exact matches per warm trial, pooled across the recorded checkpoints and scenarios at each catalog size.</p>
      <div className="table-scroll"><table>
        <thead><tr><th scope="col">Catalog</th>{available.map(strategy => <th scope="col" key={strategy}>{strategyNames[strategy]}</th>)}</tr></thead>
        <tbody>{catalogs.map(size => <tr key={size}><th scope="row">{size} tools</th>{available.map(strategy => {
          const matches = warm.filter(trial => trial.strategy === strategy && trial.catalogSize === size);
          return <td key={strategy}>{matches.filter(trial => trial.exact).length} / {matches.length}</td>;
        })}</tr>)}</tbody>
      </table></div>
      {codeRuns.length ? <p>{codeErrors} of {codeRuns.length} warm trials that entered the JavaScript sandbox encountered an execution error.</p> : null}
    </section>
    <section className="method-note"><h2>Methodology</h2><p>Model, fixture seed, tool catalog order, and execution budget are matched within each group. Ollama records input and output token counts when available. Warm and cold starts appear separately in the benchmark explorer.</p></section>
    <section className="method-note"><h2>Limitations</h2><p>The experiment uses seeded scenarios and synthetic data from two read-only servers. The recorded subset depends on the selected export. These observations describe the recorded workloads. More task families and controlled latency and schema ablations are needed before generalizing.</p></section>
  </article>;
}
