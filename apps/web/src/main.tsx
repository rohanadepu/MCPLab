import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Architecture } from "./Research";
import { Findings } from "./Findings";
import { Benchmarks } from "./Benchmarks";
import { Replay } from "./Replay";
import { loadRecordingIndex, replaySources } from "./recordings";
import type { Recording, ReplaySource } from "./recordings";
import { dispatchGuideUrl } from "./DispatchGuide";
import { currentModeId } from "../../../src/lab/strategy-names";
import "./styles.css";

const views = {
  replay: { label: "Replay", title: "Execution replay", description: "Inspect two execution strategies on the same recorded task." },
  benchmarks: { label: "Benchmarks", title: "Benchmarks", description: "Compare matched MacBook trials." },
  architecture: { label: "Architecture", title: "How the strategies work", description: "All three strategies call the same Model Context Protocol servers." },
  findings: { label: "Findings" },
} as const;

type View = keyof typeof views;
function activeView(hash: string): View {
  const name = hash.slice(1).split("?")[0];
  return Object.hasOwn(views, name) ? name as View : "replay";
}

function App() {
  const [hash, setHash] = useState(() => location.hash);
  const view = activeView(hash);
  const params = new URLSearchParams(hash.split("?")[1]);
  const section = currentModeId(params.get("section") ?? "");
  const selected = params.get("recording");
  const source: ReplaySource = selected === "local" || selected === "holdout" ? selected
    : document.documentElement.dataset.replayDefault === "local" ? "local" : "holdout";
  const [state, setState] = useState<{ source: ReplaySource; recording?: Recording; error?: string }>();
  const recording = state?.source === source ? state.recording : undefined;
  const error = state?.source === source ? state.error : undefined;
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (view !== "replay" || recording) return;
    const controller = new AbortController();
    loadRecordingIndex(controller.signal, source).then(data => {
      if (data.formatVersion !== 1 || !data.trials?.length) throw new Error("The recording has no completed attempts.");
      if (!controller.signal.aborted) setState({ source, recording: data });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setState({ source, error: cause instanceof Error ? cause.message : "Recording could not load." });
    });
    return () => controller.abort();
  }, [view, source, recording]);

  return <>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      const main = document.getElementById("main");
      main?.focus();
      main?.scrollIntoView();
    }}>Skip to content</a>
    <header className="top">
      <div className="top-inner">
        <a className="brand" href="#replay"><span className="logo" aria-hidden="true">{"{·}"}</span>CodeModeLab</a>
        <nav aria-label="Research navigation">
          {Object.entries(views).map(([id, page]) =>
            <a key={id} href={"#" + id} aria-current={id === view ? "page" : undefined}>{page.label}</a>
          )}
        </nav>
        <span className="top-recorded"><span className="source-dot" aria-hidden="true" />Recorded research</span>
      </div>
    </header>
    <main id="main" tabIndex={-1}>
      {view !== "benchmarks" && view !== "findings" && <header className="page-intro">
        <div>
          <h1>{views[view].title}</h1>
          <p>{views[view].description}</p>
        </div>
        {view === "replay" && <div className="recording-picker">
          <label className="field">Recording<select aria-label="Recording" value={source}
            onChange={event => { location.hash = "replay?recording=" + event.target.value; }}>
            {Object.entries(replaySources).map(([id, entry]) => <option key={id} value={id}>{entry.title}</option>)}
          </select></label>
          {recording && <div className="recording-label"><small>{source === "local" ? recording.label + " · " : ""}
            {recording.recorded} of {recording.planned} trials recorded
            {recording.status === "recording" ? " · pilot in progress" : recording.status === "interrupted" ? " · interrupted" : ""}</small></div>}
          {(source === "holdout" || recording?.trials.some(trial => trial.strategy.startsWith("mcp-dispatch"))) &&
            <a className="findings-link mcp-dispatch-replay-link" href={dispatchGuideUrl}>What does frozen mean?</a>}
        </div>}
      </header>}
      {view === "benchmarks" ? <Benchmarks /> : view === "architecture" ? <Architecture focusDispatch={section === "mcp-dispatch"} /> : view === "findings" ? <Findings section={section} />
        : !recording ? <div className="empty-state" role="status">
        <h2>{error ? "Recording unavailable" : "Loading the recording"}</h2>
        {error && <p>{error} {source === "local" ? <>Run <code>pnpm web:recording</code> with a local pilot directory or select the MCP Dispatch read holdout.</> : <>Run <code>pnpm web:replays</code> to restore the bundled replays.</>}</p>}
      </div> : <Replay key={source} recording={recording} source={source} />}
    </main>
    <footer className="site-footer"><span>CodeModeLab</span><span>Local inference · Real MCP traces</span></footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
