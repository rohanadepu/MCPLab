import { useMemo, useState } from "react";
import { color, groupBy, measurement, median, metricLabels, modeInfo, orderedModes, unique } from "./benchmarkDisplay";
import type { Metric } from "./benchmarkDisplay";
import type { BenchmarkStudy, BenchmarkTrial } from "./benchmarkTypes";
import { integer, labelModel } from "./recordings";
import { DispatchDisclosure } from "./DispatchGuide";
import "./benchmarkOverview.css";

const axisLabels = { ...metricLabels, completion: "Completion rate" } as const;
type AxisMetric = keyof typeof axisLabels;
type ScopedTrial = { trial: BenchmarkTrial; study: string; condition: string };
type Summary = {
  id: string; mode: string; model: string; x: number | null; y: number | null;
  completed: number; attempted: number; measured: number; studies: number;
};

function collectTrials(studies: BenchmarkStudy[]): ScopedTrial[] {
  return studies.flatMap(study => study.panels.flatMap(panel => panel.kind === "model" ? panel.trials.map(trial => ({
    trial, study: study.id, condition: JSON.stringify([study.id, panel.id, trial.pair, trial.model]),
  })) : []));
}

function sharedConditions(rows: ScopedTrial[], modes: string[]) {
  return [...groupBy(rows, row => row.condition).values()].filter(group =>
    modes.every(mode => group.filter(row => row.trial.mode === mode).length === 1)).flat();
}

function summarize(rows: ScopedTrial[], x: AxisMetric, y: AxisMetric, matching: boolean): Summary[] {
  const groups = groupBy(rows, ({ trial }) => JSON.stringify([trial.mode, trial.model]));
  const costs = [x, y].filter(metric => metric !== "completion");
  const measuredSuccess = ({ trial }: ScopedTrial) => trial.complete && costs.every(metric => {
    const value = trial[metric];
    return typeof value === "number" && Number.isFinite(value);
  });
  const sharedCosts = matching ? new Set([...groupBy(rows, row => row.condition).entries()]
    .filter(([, group]) => group.every(measuredSuccess)).map(([key]) => key)) : undefined;
  return [...groups.entries()].map(([id, group]) => {
    const { mode, model } = group[0].trial;
    const completed = group.filter(row => row.trial.complete);
    const measured = sharedCosts ? group.filter(row => sharedCosts.has(row.condition)) : group.filter(measuredSuccess);
    const value = (metric: AxisMetric) => metric === "completion" ? 100 * completed.length / group.length
      : median(measured.map(row => row.trial[metric]!));
    return { id, mode, model, x: value(x), y: value(y), completed: completed.length,
      attempted: group.length, measured: measured.length, studies: unique(group.map(row => row.study)).length };
  });
}

function ticks(metric: AxisMetric, values: (number | null)[]) {
  if (metric === "completion") return [0, 25, 50, 75, 100];
  const max = Math.max(1, ...values.flatMap(value => value ?? []));
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find(candidate => candidate * magnitude >= rough)! * magnitude;
  return [0, step, 2 * step, 3 * step, 4 * step];
}

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const tickLabel = (metric: AxisMetric, n: number) => metric === "completion" ? n + "%"
  : metric === "elapsedMs" ? decimal.format(n / 1000) + "s"
  : metric === "tokens" || metric === "uncached" ? compact.format(n) : decimal.format(n);
const axisValue = (metric: AxisMetric, n: number | null) => n == null ? "—"
  : metric === "completion" ? decimal.format(n) + "%" : measurement(metric, n);

function CheckpointMark({ model, models }: { model: string; models: string[] }) {
  return <i className="overview-mark" data-shape={models.indexOf(model) % 3} aria-hidden="true" />;
}

function Scatter({ points, x, y, models, active, onSelect }: {
  points: Summary[]; x: AxisMetric; y: AxisMetric; models: string[]; active?: string; onSelect: (id: string) => void;
}) {
  const plotted = points.flatMap(point => point.x == null || point.y == null ? [] : [{ ...point, x: point.x, y: point.y }]);
  const xTicks = ticks(x, plotted.map(point => point.x));
  const yTicks = ticks(y, plotted.map(point => point.y));
  const maxX = xTicks[xTicks.length - 1];
  const maxY = yTicks[yTicks.length - 1];
  const groups = groupBy(plotted, point => JSON.stringify([point.x, point.y]));
  return <div className="overview-chart" role="group" aria-label={axisLabels[y] + " versus " + axisLabels[x]}>
    <div className="overview-plot">
      <div className="overview-y-title" aria-hidden="true">{axisLabels[y]}</div>
      {xTicks.map(value => <span className="overview-grid-x" key={value} style={{ left: value * 100 / maxX + "%" }} aria-hidden="true">
        <span>{tickLabel(x, value)}</span>
      </span>)}
      {yTicks.map(value => <span className="overview-grid-y" key={value} style={{ bottom: value * 100 / maxY + "%" }} aria-hidden="true">
        <span>{tickLabel(y, value)}</span>
      </span>)}
      {[...groups.entries()].map(([coords, group]) => <div className="overview-anchor" key={coords}
        style={{ left: group[0].x * 100 / maxX + "%", bottom: group[0].y * 100 / maxY + "%" }}>
        {group.map(point => {
          const mode = modeInfo(point.mode);
          const title = mode.name + " · " + labelModel(point.model) + " · " + axisValue(x, point.x) + " / " + axisValue(y, point.y);
          return <button className="overview-point" type="button" key={point.id} aria-label={title} aria-pressed={point.id === active}
            title={title} onPointerEnter={() => onSelect(point.id)} onFocus={() => onSelect(point.id)}
            onClick={() => onSelect(point.id)} style={color(mode.color)}>
            <CheckpointMark model={point.model} models={models} />
          </button>;
        })}
      </div>)}
      {!plotted.length && <p className="overview-empty">No points have data for both axes in this selection.</p>}
      <div className="overview-x-title" aria-hidden="true">{axisLabels[x]}</div>
    </div>
  </div>;
}

export function BenchmarkOverview({ studies }: { studies: BenchmarkStudy[] }) {
  const [scope, setScope] = useState("");
  const [checkpoint, setCheckpoint] = useState("");
  const [x, setX] = useState<AxisMetric>("tokens");
  const [y, setY] = useState<AxisMetric>("completion");
  const [hidden, setHidden] = useState<string[]>([]);
  const [match, setMatch] = useState(false);
  const [selected, setSelected] = useState("");
  const all = useMemo(() => collectTrials(studies), [studies]);
  const models = unique(all.map(row => row.trial.model)).sort();
  const relevant = all.filter(row => (!scope || row.study === scope) && (!checkpoint || row.trial.model === checkpoint));
  const modes = orderedModes(relevant.map(row => row.trial.mode));
  const shown = modes.filter(mode => !hidden.includes(mode));
  const matching = match && shown.length > 1;
  const visible = relevant.filter(row => shown.includes(row.trial.mode));
  const rows = matching ? sharedConditions(visible, shown) : visible;
  const points = summarize(rows, x, y, matching).sort((a, b) => modes.indexOf(a.mode) - modes.indexOf(b.mode) || a.model.localeCompare(b.model));
  const active = points.find(point => point.id === selected) ?? points.find(point => point.x != null && point.y != null) ?? points[0];
  const axisOptions = (other: AxisMetric) => Object.entries(axisLabels).map(([id, label]) =>
    <option key={id} value={id} disabled={id === other}>{label}</option>);
  const compareToSearch = (mode: string) => {
    setHidden(orderedModes(all.map(row => row.trial.mode)).filter(id => id !== mode && id !== "search"));
    setMatch(true);
  };
  const includedStudies = unique(rows.map(row => row.study)).length;
  const conditions = unique(rows.map(row => row.condition)).length;
  return <section className="bench-card benchmark-overview" aria-labelledby="benchmark-map-title">
    <header className="bench-card-head">
      <div><h2 id="benchmark-map-title">Performance map</h2>
        <p>Each point compares one execution method and model checkpoint.</p></div>
    </header>
    <div className="overview-controls">
      <label className="field">Study scope<select aria-label="Study scope" value={scope} onChange={event => setScope(event.target.value)}>
        <option value="">All studies</option>
        {studies.map(study => <option key={study.id} value={study.id}>{study.title}</option>)}
      </select></label>
      <label className="field">Checkpoint<select aria-label="Overview checkpoint" value={checkpoint} onChange={event => setCheckpoint(event.target.value)}>
        <option value="">All checkpoints</option>
        {models.map(model => <option value={model} key={model}>{labelModel(model)}</option>)}
      </select></label>
      <label className="field">X axis<select aria-label="X axis" value={x} onChange={event => setX(event.target.value as AxisMetric)}>
        {axisOptions(y)}
      </select></label>
      <label className="field">Y axis<select aria-label="Y axis" value={y} onChange={event => setY(event.target.value as AxisMetric)}>
        {axisOptions(x)}
      </select></label>
    </div>
    <div className="overview-method-bar" role="group" aria-label="Execution methods">
      {modes.map(id => {
        const mode = modeInfo(id);
        return <button className="overview-method" type="button" key={id} aria-pressed={shown.includes(id)} style={color(mode.color)}
          onClick={() => setHidden(previous => previous.includes(id) ? previous.filter(key => key !== id) : [...previous, id])}>
          <i aria-hidden="true" />{mode.name}
        </button>;
      })}
    </div>
    <DispatchDisclosure />
    <div className="overview-matching">
      <label><input type="checkbox" checked={matching} disabled={shown.length < 2}
        onChange={event => setMatch(event.target.checked)} /> Match conditions across selected methods</label>
      {modes.includes("mcp-dispatch-v3") && modes.includes("search") && <button className="bench-action" type="button"
        onClick={() => compareToSearch("mcp-dispatch-v3")}>MCP Dispatch vs Search</button>}
      {modes.includes("traditional") && modes.includes("search") && <button className="bench-action" type="button"
        onClick={() => compareToSearch("traditional")}>Traditional vs Search</button>}
      {hidden.length > 0 && <button className="bench-action" type="button"
        onClick={() => { setHidden([]); setMatch(false); }}>Reset methods</button>}
    </div>
    <p className="overview-coverage" aria-live="polite">
      <strong>{integer.format(rows.length)} trials</strong>
      <span>{includedStudies} {includedStudies === 1 ? "study" : "studies"}</span>
      <span>{integer.format(conditions)} {matching ? "shared " : ""}conditions</span>
    </p>
    <Scatter points={points} x={x} y={y} models={models} active={active?.id} onSelect={setSelected} />
    <div className="overview-checkpoints" aria-label="Checkpoint shapes">
      {models.filter(model => points.some(point => point.model === model)).map(model => <span key={model}>
        <CheckpointMark model={model} models={models} />{labelModel(model)}
      </span>)}
    </div>
    {active && <div className="overview-selection" style={color(modeInfo(active.mode).color)}>
      <strong>{modeInfo(active.mode).name}</strong><span>{labelModel(active.model)}</span>
      <span>{axisLabels[x]} <b>{axisValue(x, active.x)}</b></span>
      <span>{axisLabels[y]} <b>{axisValue(y, active.y)}</b></span>
      <span><b>{active.completed}/{active.attempted}</b> completed</span>
    </div>}
    {!rows.length && <p className="bench-quiet">{matching ? "Try fewer methods or a wider study scope to find shared conditions." : "Choose methods with recorded trials in this selection."}</p>}
    <p className="overview-note">
      {matching ? "Shared conditions use the same panel, checkpoint, task and fixture settings for each selected method."
        : "All recorded results combine different tasks, budgets and cache settings. Match conditions for a head-to-head comparison."}
      {" "}Completion follows each panel’s scoring rules. {matching
        ? "Cost medians use cases every selected method completed with the selected measurements."
        : "Cost medians use successful trials with the selected measurements."}
      {" "}Storage protocol probes are reported in their study panels.
    </p>
    {!!points.length && <div className="table-scroll overview-table" tabIndex={0} role="region" aria-label="Performance comparison table">
      <table>
        <thead><tr><th scope="col">Method / checkpoint</th><th scope="col">{axisLabels[x]}</th><th scope="col">{axisLabels[y]}</th>
          <th scope="col">Completed</th><th scope="col">Cost samples</th><th scope="col">Studies</th></tr></thead>
        <tbody>{points.map(point => <tr key={point.id} data-active={point.id === active?.id} style={color(modeInfo(point.mode).color)}>
          <th scope="row"><button type="button" className="overview-table-method" onClick={() => setSelected(point.id)}>
            <CheckpointMark model={point.model} models={models} />
            <span>{modeInfo(point.mode).name}<small>{labelModel(point.model)}</small></span></button></th>
          <td>{axisValue(x, point.x)}</td><td>{axisValue(y, point.y)}</td>
          <td>{point.completed}/{point.attempted}</td><td>{point.measured}</td><td>{point.studies}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}
