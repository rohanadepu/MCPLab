import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { integer, labelModel, labelTask, loadRecordingIndex, milliseconds } from "./recordings";
import type { Recording } from "./recordings";
import type { BenchmarkCatalog, BenchmarkPanel, BenchmarkStudy, BenchmarkTrial, ModelPanel, ProbePanel } from "./benchmarkTypes";
import "./benchmarks.css";

const modes: Record<string, { name: string; color: string }> = {
  "toolmode-v3": { name: "ToolMode", color: "#c4f58a" },
  "toolmode-v2": { name: "ToolMode (first shortlist)", color: "#e8bf83" },
  toolmode: { name: "ToolMode (frozen)", color: "#82aefc" },
  search: { name: "Fixed Search", color: "#6edacb" },
  traditional: { name: "Fixed Direct", color: "#a7a9ef" },
  code: { name: "Fixed Code Mode", color: "#e7bf83" },
  "openclaw-search": { name: "OpenClaw Search", color: "#d4a9f2" },
  "openclaw-direct": { name: "OpenClaw Direct", color: "#f2a4ac" },
  "openclaw-code": { name: "OpenClaw Code", color: "#c2a4d1" },
};

const outcomeNames: Record<string, string> = {
  incorrect_answer: "Incorrect answer", incorrect_state: "Incorrect state", invalid_answer: "Invalid answer",
  output_limit: "Output cap", turn_budget: "Request cap", timeout: "Timeout", cancelled: "Cancelled",
  context_overflow: "Context overflow", host_context_precheck: "Host context limit", runner_error: "Host error",
  write_unverified: "Unverified write", exact: "Missing required evidence", execution_error: "Execution error",
  unstructured_answer: "Unstructured answer", json_schema_mismatch: "JSON schema mismatch", embedded_json: "Embedded JSON",
  missing_answer: "Missing answer", unparseable_answer: "Unparseable answer", setup_error: "Setup error",
  stalled_progress: "Stalled progress", stalled_retries: "Repeated tool error",
};
const metricLabels = {
  tokens: "Total tokens", uncached: "Uncached + output", elapsedMs: "Elapsed time", requests: "Model calls",
} as const;
type Metric = keyof typeof metricLabels;
const outcomes = (key: string) => outcomeNames[key] ?? key.replaceAll("_", " ");
const modeInfo = (id: string) => modes[id] ?? { name: id, color: "#97aabf" };
const color = (value: string): CSSProperties => ({ "--benchmark-series": value }) as CSSProperties;
const unique = <T,>(values: T[]) => [...new Set(values)];
function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const midpoint = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[midpoint] : (sorted[midpoint - 1] + sorted[midpoint]) / 2;
}

function measurement(metric: Metric, value: number) {
  if (metric === "elapsedMs") return milliseconds(value);
  return metric === "requests" ? Number(value.toFixed(1)).toString() : integer.format(Math.round(value));
}

function Mode({ id }: { id: string }) {
  const info = modeInfo(id);
  return <span className="bench-mode" style={color(info.color)}><i aria-hidden="true" />{info.name}</span>;
}

function MetricTabs<T extends string>({ label, choices, active, onChange }: {
  label: string; choices: [T, string][]; active: T; onChange: (key: T) => void;
}) {
  return <div className="bench-tabs" role="group" aria-label={label}>
    {choices.map(([key, name]) => <button type="button" key={key} aria-pressed={active === key}
      onClick={() => onChange(key)}>{name}</button>)}
  </div>;
}

function Axis({ labels }: { labels: string[] }) {
  return <div className="bench-axis" aria-hidden="true">{labels.map(label => <span key={label}>{label}</span>)}</div>;
}

function RateBar({ label, value, total, tint }: { label: ReactNode; value: number; total: number; tint: string }) {
  return <div className="bench-rate-row" style={color(tint)}>
    <div className="bench-rate-label">{label}<strong>{value}<small> / {total}</small></strong></div>
    <div className="bench-track" aria-hidden="true"><span style={{ width: 100 * value / Math.max(1, total) + "%" }} /></div>
  </div>;
}

function CompletionChart({ rows, ids, label }: { rows: BenchmarkTrial[]; ids: string[]; label: string }) {
  return <section className="bench-card" aria-label={label}>
    <header className="bench-card-head"><div><h2>{label}</h2><p>Successful attempts out of all recorded attempts.</p></div></header>
    <div className="bench-plot">
      <Axis labels={["0%", "25%", "50%", "75%", "100%"]} />
      {ids.map(id => {
        const trials = rows.filter(row => row.mode === id);
        return <RateBar key={id} label={<Mode id={id} />} total={trials.length}
          value={trials.filter(row => row.complete).length} tint={modeInfo(id).color} />;
      })}
    </div>
  </section>;
}

function efficiencyPairs(rows: BenchmarkTrial[], mode: string, reference: string, metric: Metric) {
  const baselines = new Map(rows.filter(row => row.mode === reference && row.complete)
    .map(row => [row.pair + "|" + row.model, row]));
  return rows.flatMap(row => {
    if (row.mode !== mode || !row.complete || row[metric] == null) return [];
    const baseline = baselines.get(row.pair + "|" + row.model)?.[metric];
    return baseline == null || baseline <= 0 ? [] : [100 * (row[metric] - baseline) / baseline];
  });
}

function EfficiencyChart({ rows, ids }: { rows: BenchmarkTrial[]; ids: string[] }) {
  const [metric, setMetric] = useState<Metric>("tokens");
  const [selectedReference, setReference] = useState("");
  const reference = ids.includes(selectedReference) ? selectedReference
    : ["search", "toolmode", "openclaw-search"].find(id => ids.includes(id)) ?? ids[0];
  const paired = ids.length > 1;
  const results = (paired ? ids.filter(id => id !== reference) : ids).map(id => {
    const samples = paired ? efficiencyPairs(rows, id, reference, metric) : rows.flatMap(row =>
      row.mode === id && row.complete && row[metric] != null ? [row[metric]] : []);
    return { id, n: samples.length, value: median(samples) };
  });
  const maximum = Math.max(0, ...results.map(row => Math.abs(row.value ?? 0)));
  const span = paired ? Math.max(10, Math.ceil(maximum / 10) * 10) : Math.max(1, maximum);
  const deltaLabel = (value: number) => (value > .05 ? "+" : value < -.05 ? "−" : "") + Math.abs(value).toFixed(1) + "%";
  return <section className="bench-card" aria-label="Efficiency on shared successes">
    <header className="bench-card-head"><div><h2>{paired ? "Efficiency on shared successes" : "Cost on completed attempts"}</h2>
      <p>{paired ? "Median percentage change versus the reference." : "Median of completed attempts with measured cost."}</p></div></header>
    <MetricTabs label="Efficiency metric" choices={Object.entries(metricLabels) as [Metric, string][]} active={metric} onChange={setMetric} />
    {paired && <label className="field bench-reference">Reference mode
      <select value={reference} onChange={event => setReference(event.target.value)}>
        {ids.map(id => <option key={id} value={id}>{modeInfo(id).name}</option>)}
      </select>
    </label>}
    <div className="bench-plot bench-cost">
      {paired && <Axis labels={[`−${span}%`, "0%", `+${span}%`]} />}
      {results.map(row => <div className="bench-rate-row" style={color(modeInfo(row.id).color)} key={row.id}>
        <div className="bench-rate-label"><Mode id={row.id} /><strong>{row.value === null ? "—"
          : paired ? deltaLabel(row.value) : measurement(metric, row.value)}<small> · {row.n} {paired ? "pairs" : "runs"}</small></strong></div>
        <div className={paired ? "bench-track bench-diverging" : "bench-track"} aria-hidden="true">
          {row.value !== null && <span style={paired ? {
            width: Math.abs(row.value) / span * 50 + "%",
            [row.value < 0 ? "right" : "left"]: "50%",
          } : { width: row.value / span * 100 + "%" }} />}
        </div>
      </div>)}
      {results.every(row => !row.n) && <p className="bench-quiet">No eligible {paired ? "paired successes" : "measurements"} for this selection.</p>}
    </div>
    {metric === "uncached" && <p className="bench-quiet">Reported input minus cached input, plus generated tokens.</p>}
  </section>;
}

function WriteEvidence({ rows, ids }: { rows: BenchmarkTrial[]; ids: string[] }) {
  return <section className="bench-card">
    <header className="bench-card-head"><div><h2>Write verification</h2><p>Persisted state and observed tool sequence.</p></div></header>
    <div className="bench-evidence">{ids.map(id => {
      const trials = rows.filter(row => row.mode === id && row.state !== undefined);
      if (!trials.length) return null;
      return <div key={id}><Mode id={id} />
        <RateBar label="Exact persisted state" value={trials.filter(row => row.state).length} total={trials.length} tint={modeInfo(id).color} />
        <RateBar label="Verified tool sequence" value={trials.filter(row => row.verified).length} total={trials.length} tint="#91a6c6" />
      </div>;
    })}</div>
  </section>;
}

function FailureChart({ rows }: { rows: BenchmarkTrial[] }) {
  const counts = groupBy(rows.filter(row => !row.complete), row => row.outcome);
  const entries = [...counts.entries()].sort((a, b) => b[1].length - a[1].length);
  return <section className="bench-card">
    <header className="bench-card-head"><div><h2>Incomplete attempts</h2><p>Recorded reasons across the current selection.</p></div></header>
    <div className="bench-plot">{entries.length ? entries.map(([key, matches]) => <RateBar key={key}
      label={outcomes(key)} value={matches.length} total={rows.length} tint="#e7a993" />)
      : <p className="bench-quiet">Every attempt in this selection completed.</p>}</div>
  </section>;
}

function RouteChart({ rows }: { rows: BenchmarkTrial[] }) {
  const decisions = rows.flatMap(row => row.route ? [row.route] : []);
  const names: Record<string, string> = { traditional: "Direct", search: "Search", code: "Code Mode" };
  return <section className="bench-card">
    <header className="bench-card-head"><div><h2>Routes selected</h2><p>Choices made before the first model call.</p></div></header>
    <div className="bench-plot">{[...groupBy(decisions, route => route)].map(([route, entries]) => <RateBar
      key={route} label={names[route] ?? route} value={entries.length} total={decisions.length} tint={modeInfo(route).color} />)}</div>
  </section>;
}

function WorkflowTable({ rows, ids, measure }: { rows: BenchmarkTrial[]; ids: string[]; measure: ModelPanel["measure"] }) {
  const [visible, setVisible] = useState(false);
  const grouped = [...groupBy(rows, row => row.task).values()];
  return <section className="bench-card bench-table-card">
    <header className="bench-card-head"><div><h2>Workflow breakdown</h2>
      <p>{measure === "answer" ? "Exact answers" : "Completed workflows"} by scenario and mode.</p></div>
      {grouped.length > 8 && <button type="button" className="bench-action" onClick={() => setVisible(!visible)}>
        {visible ? "Show fewer" : `Show all ${grouped.length}`}
      </button>}</header>
    {ids.length > 1 && <p className="bench-table-hint">Scroll sideways to compare all modes.</p>}
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Workflow results table"><table>
      <thead><tr><th scope="col">Scenario</th><th scope="col">Tools</th>
        {ids.map(id => <th scope="col" key={id}><Mode id={id} /></th>)}
      </tr></thead>
      <tbody>{(visible ? grouped : grouped.slice(0, 8)).map(group => <tr key={group[0].task}>
        <th scope="row">{group[0].title}</th>
        <td>{unique(group.map(row => row.catalog)).sort((a, b) => a - b).join(", ")}</td>
        {ids.map(id => {
          const runs = group.filter(row => row.mode === id);
          const completed = runs.filter(row => row.complete).length;
          return <td key={id} className={runs.length && completed === runs.length ? "bench-table-complete" : undefined}>
            {runs.length ? `${completed} / ${runs.length}` : "—"}</td>;
        })}
      </tr>)}</tbody>
    </table></div>
  </section>;
}

function Sources({ panel }: { panel: BenchmarkPanel }) {
  return <section className="bench-sources" aria-label="Benchmark evidence">
    <div><h2>Evidence</h2><p>Methodology, scores, and reproducible traces.</p></div>
    <div>{panel.sources.map(item => <a key={item.url} href={item.url}
      target={item.url.startsWith("https:") ? "_blank" : undefined} rel="noreferrer">{item.title}<span aria-hidden="true">↗</span></a>)}</div>
  </section>;
}

function ModelDashboard({ panel }: { panel: ModelPanel }) {
  const [model, setModel] = useState("");
  const [catalog, setCatalog] = useState("");
  const [condition, setCondition] = useState("");
  const models = unique(panel.trials.map(row => row.model));
  const sizes = unique(panel.trials.map(row => row.catalog)).sort((a, b) => a - b);
  const conditions = unique(panel.trials.flatMap(row => row.condition ?? []));
  const rows = panel.trials.filter(row => (!model || row.model === model) && (!catalog || String(row.catalog) === catalog)
    && (!condition || row.condition === condition));
  const available = unique(rows.map(row => row.mode));
  const ids = [...Object.keys(modes).filter(id => available.includes(id)), ...available.filter(id => !modes[id])];
  const groups = unique(rows.map(row => row.pair));
  return <>
    <section className="bench-panel-heading">
      <div><h2>{panel.title}</h2><p>{panel.description}</p></div>
      <dl className="bench-panel-stats">
        <div><dt>Attempts</dt><dd>{integer.format(rows.length)}</dd></div>
        <div><dt>Matched conditions</dt><dd>{integer.format(groups.length)}</dd></div>
        <div><dt>Context</dt><dd>{panel.context ? integer.format(panel.context) : "—"}</dd></div>
      </dl>
    </section>
    <div className="bench-filters">
      <label className="field">Checkpoint<select value={models.length === 1 ? models[0] : model} onChange={event => setModel(event.target.value)}>
        {models.length > 1 && <option value="">All checkpoints</option>}
        {models.map(id => <option key={id} value={id}>{labelModel(id)}</option>)}
      </select></label>
      <label className="field">Tool catalog<select value={catalog} onChange={event => setCatalog(event.target.value)}>
        <option value="">All catalog sizes</option>
        {sizes.map(size => <option key={size} value={size}>{size} tools</option>)}
      </select></label>
      {conditions.length > 1 && <label className="field">Condition<select value={condition} onChange={event => setCondition(event.target.value)}>
        <option value="">All conditions</option>
        {conditions.map(id => <option key={id} value={id}>{id}</option>)}
      </select></label>}
      <div className="bench-cache"><small>Cache setup</small><span>{panel.cache}</span></div>
    </div>
    {rows.length ? <>
      <div className="bench-card-grid">
        <CompletionChart rows={rows} ids={ids} label={panel.measure === "answer" ? "Exact answers" : "Workflow completion"} />
        <EfficiencyChart rows={rows} ids={ids} />
      </div>
      <WorkflowTable rows={rows} ids={ids} measure={panel.measure} />
      <div className="bench-card-grid">
        <FailureChart rows={rows} />
        {rows.some(row => row.state !== undefined) ? <WriteEvidence rows={rows} ids={ids} />
          : rows.some(row => row.route) && <RouteChart rows={rows} />}
      </div>
    </> : <div className="bench-card" role="status"><h2>No matching attempts</h2><p>Choose another checkpoint, catalog size, or condition.</p></div>}
    <Sources panel={panel} />
  </>;
}

function ProbeDashboard({ panel }: { panel: ProbePanel }) {
  const grouped = [...groupBy(panel.checks, check => check.group)];
  return <>
    <section className="bench-panel-heading"><div><h2>{panel.title}</h2><p>{panel.description}</p></div>
      <dl className="bench-panel-stats"><div><dt>Checks passed</dt><dd>{panel.checks.reduce((sum, row) => sum + row.passed, 0)}</dd></div>
        <div><dt>Checks run</dt><dd>{panel.checks.reduce((sum, row) => sum + row.attempted, 0)}</dd></div></dl>
    </section>
    <div className="bench-card-grid">{grouped.map(([group, checks]) => <section className="bench-card" key={group}>
      <header className="bench-card-head"><h2>{group}</h2><span className="bench-unit">PASS RATE</span></header>
      <div className="bench-plot"><Axis labels={["0%", "25%", "50%", "75%", "100%"]} />
        {checks.map(check => <RateBar key={check.title} label={check.title} value={check.passed} total={check.attempted} tint="#c4f58a" />)}</div>
    </section>)}</div>
    <Sources panel={panel} />
  </>;
}

function replayStudy(recording: Recording): BenchmarkStudy {
  const trials = recording.trials.map((row): BenchmarkTrial => {
    const metrics = row.metrics?.measured;
    return {
      id: row.id, pair: row.pairId, task: row.taskId, title: labelTask(recording.trials, row.taskId),
      mode: row.strategy, model: row.model, catalog: row.catalogSize, seed: row.seed,
      condition: row.phase === "cold" ? "Cold start" : "Warm",
      complete: row.exact, outcome: row.exact ? "exact" : row.outcome === "submitted" ? "incorrect_answer" : row.outcome,
      tokens: metrics?.totalTokens ?? null, uncached: null, elapsedMs: metrics?.elapsedMs ?? null, requests: row.metrics?.modelCalls ?? null,
    };
  });
  return { id: "replay-pilot", title: "Original replay pilot", category: "Read", panels: [{
    kind: "model", id: "pilot", title: recording.label,
    description: "The recorded pilot linked to the execution replay.", cache: "Warm and cold starts",
    context: recording.settings?.context, measure: "answer", trials, sources: [{ title: "Open replay", url: "#replay" }],
  }] };
}

const hashOptions = () => {
  const params = new URLSearchParams(location.hash.split("?")[1]);
  const studyId = (params.get("study") ?? "").replace(/^adaptive-(?=pilot$|controls$)/, "toolmode-");
  return { studyId, panelId: params.get("panel") ?? "" };
};

export function Benchmarks() {
  const [state, setState] = useState<{ catalog?: BenchmarkCatalog; error?: string }>({});
  const [{ studyId, panelId }, setSelection] = useState(hashOptions);
  useEffect(() => {
    const selectFromHash = () => setSelection(hashOptions());
    window.addEventListener("hashchange", selectFromHash);
    return () => window.removeEventListener("hashchange", selectFromHash);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const url = new URL("benchmarks/catalog.json", new URL(import.meta.env.BASE_URL, document.baseURI));
    Promise.allSettled([
      fetch(url, { signal: controller.signal }).then(async response => {
        if (!response.ok) throw new Error("Benchmark data could not load.");
        const data = await response.json() as BenchmarkCatalog;
        if (data.version !== 1 || !data.studies?.length) throw new Error("The benchmark catalog is empty.");
        return data;
      }),
      loadRecordingIndex(controller.signal),
    ]).then(([result, replay]) => {
      if (controller.signal.aborted) return;
      if (result.status === "rejected") {
        setState({ error: result.reason instanceof Error ? result.reason.message : "Benchmark data could not load." });
        return;
      }
      const catalog = result.value;
      if (replay.status === "fulfilled" && replay.value.trials?.length) catalog.studies.push(replayStudy(replay.value));
      setState({ catalog });
    });
    return () => controller.abort();
  }, []);

  const catalog = state.catalog;
  const study = catalog?.studies.find(item => item.id === studyId) ?? catalog?.studies[0];
  const panel = study?.panels.find(item => item.id === panelId) ?? study?.panels[0];
  const allPanels = catalog?.studies.flatMap(item => item.panels) ?? [];
  const allAttempts = allPanels.reduce((sum, item) => sum + (item.kind === "model" ? item.trials.length : 0), 0);
  const allProbes = allPanels.reduce((sum, item) => sum + (item.kind === "probe" ? item.checks.reduce((count, check) => count + check.attempted, 0) : 0), 0);
  const selectStudy = (id: string, nextPanel = "") => {
    const params = new URLSearchParams({ study: id });
    if (nextPanel) params.set("panel", nextPanel);
    location.hash = "benchmarks?" + params;
  };

  return <div className="benchmark-page">
    <header className="bench-hero">
      <div><h1>Benchmarks</h1>
        <p>Compare MCP execution on matched MacBook trials.</p></div>
      {catalog && <dl className="bench-hero-stats">
        <div><dt>Studies</dt><dd>{catalog.studies.length}</dd></div>
        <div><dt>Model trials</dt><dd>{integer.format(allAttempts)}</dd></div>
        <div><dt>Protocol probes</dt><dd>{integer.format(allProbes)}</dd></div>
      </dl>}
    </header>
    {catalog && study && panel ? <div className="bench-layout">
      <aside className="bench-sidebar">
        <h2>Studies</h2>
        <label className="field bench-study-select">Study<select aria-label="Study" value={study.id} onChange={event => selectStudy(event.target.value)}>
          {catalog.studies.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label>
        <nav aria-label="Benchmark studies" className="bench-study-list">{catalog.studies.map(item =>
          <button type="button" key={item.id} onClick={() => selectStudy(item.id)} aria-pressed={item.id === study.id}>
            <span>{item.title}</span><small>{item.category} · {item.panels.length} {item.panels.length === 1 ? "panel" : "panels"}</small>
          </button>)}</nav>
      </aside>
      <div className="bench-content">
        {study.panels.length > 1 && <MetricTabs label="Study panels" choices={study.panels.map(item => [item.id, item.title])}
          active={panel.id} onChange={id => selectStudy(study.id, id)} />}
        {panel.kind === "model" ? <ModelDashboard key={study.id + "/" + panel.id} panel={panel} />
          : <ProbeDashboard key={study.id + "/" + panel.id} panel={panel} />}
      </div>
    </div> : <div className="bench-card" role="status"><h2>{state.error ?? "Loading benchmark data"}</h2></div>}
  </div>;
}
