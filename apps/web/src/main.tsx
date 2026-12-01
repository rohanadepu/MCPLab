import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Architecture, Findings } from "./Research";
import { Benchmarks } from "./Benchmarks";
import { Replay } from "./Replay";
import { loadRecording } from "./recordings";
import type { Recording } from "./recordings";
import "./styles.css";

const views = {
  replay: { label: "Replay", title: "Execution replay", description: "Inspect two execution strategies on the same recorded task." },
  benchmarks: { label: "Benchmarks", title: "Benchmarks", description: "Compare matched MacBook trials." },
  architecture: { label: "Architecture", title: "How the strategies work", description: "All three strategies call the same Model Context Protocol servers." },
  findings: { label: "Findings", title: "Research findings", description: "What the MacBook studies establish about MCP execution." },
} as const;

type View = keyof typeof views;
function activeView(): View {
  const name = location.hash.slice(1).split("?")[0];
  return Object.hasOwn(views, name) ? name as View : "replay";
}

function App() {
  const [view, setView] = useState<View>(activeView);
  const [recording, setRecording] = useState<Recording>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const onHash = () => setView(activeView());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (view !== "replay" || recording) return;
    const controller = new AbortController();
    loadRecording<Recording>("summary.json", controller.signal).then(data => {
      if (data.formatVersion !== 1 || !data.trials?.length) throw new Error("The recording has no completed attempts.");
      if (!controller.signal.aborted) setRecording(data);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Recording could not load.");
    });
    return () => controller.abort();
  }, [view, recording]);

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
      {view !== "benchmarks" && <header className="page-intro">
        <div>
          <h1>{views[view].title}</h1>
          <p>{views[view].description}</p>
        </div>
        {view === "replay" && recording && <div className="recording-label"><span>{recording.label}</span><small>{recording.recorded} of {recording.planned} trials recorded{recording.status === "recording" ? " · pilot in progress" : recording.status === "interrupted" ? " · interrupted" : ""}</small></div>}
      </header>}
      {view === "benchmarks" ? <Benchmarks /> : view === "architecture" ? <Architecture /> : view === "findings" ? <Findings />
        : !recording ? <div className="empty-state" role="status">
        <h2>{error ? "Recording unavailable" : "Loading the recording"}</h2>
        {error ? <p>{error} Run <code>pnpm web:recording</code> with a local pilot directory and reload this page.</p> : null}
      </div> : <Replay recording={recording} />}
    </main>
    <footer className="site-footer"><span>CodeModeLab</span><span>Local inference · Real MCP traces</span></footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
