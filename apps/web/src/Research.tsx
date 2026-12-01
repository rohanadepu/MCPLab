import { useEffect, useRef } from "react";
import { ToolModeVariants } from "./ToolModeGuide";

const architecture = [
  { id: "traditional", title: "Traditional MCP", steps: ["List catalog", "Choose typed tool", "Read each result", "Submit answer"],
    detail: "The model receives every operation schema on each turn. It can request independent operations together. Dependent operations require the model to inspect a previous result first." },
  { id: "search", title: "Progressive discovery", steps: ["Search by intent", "Reveal matching schemas", "Call typed tools", "Submit answer"],
    detail: "The host indexes the same catalog and reveals metadata on demand. Search adds a model-visible step and can miss relevant tools when names and descriptions overlap." },
  { id: "code", title: "Code Mode", steps: ["Search by intent", "Write JavaScript", "Run sandboxed calls", "Submit answer"],
    detail: "The model receives signatures derived from the same schemas. Its program can branch, paginate, call operations concurrently, and return a smaller result. The runner counts every underlying MCP operation." },
];

export function Architecture({ focusToolMode }: { focusToolMode: boolean }) {
  const guide = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusToolMode) return;
    guide.current?.focus({ preventScroll: true });
    guide.current?.scrollIntoView({ block: "start" });
  }, [focusToolMode]);

  return <div className="research-page">
    <div className="architecture-list">{architecture.map(item =>
      <article className={"architecture-row " + item.id} key={item.id}>
        <div><span className="strategy-mark" aria-hidden="true" /><h2>{item.title}</h2><p>{item.detail}</p></div>
        <ol aria-label={item.title + " workflow"}>{item.steps.map(step => <li key={step}>{step}</li>)}</ol>
      </article>
    )}</div>
    <section className="method-note toolmode-architecture" tabIndex={-1} ref={guide} aria-labelledby="toolmode-architecture-title">
      <h2 id="toolmode-architecture-title">ToolMode</h2>
      <p>ToolMode is CodeModeLab’s host-side router. It selects Direct, Search, or Code Mode before the first model request and can preload a short list of relevant tools. Benchmark panels show which route it selected.</p>
      <ToolModeVariants />
      <p>In the 25-tool issue lookup, the first shortlist exposed <code>list_issues</code> first. The refined shortlist exposed <code>get_issue</code>, which let the model go straight to the requested record.</p>
      <a className="findings-link" href="#benchmarks?study=router&panel=breadth">See the first shortlist benchmark</a>
      <p>The default CLI enables the refined shortlist for catalogs where every tool is marked read-only. Catalogs with writable or unmarked tools use the frozen rules. Some write studies tested the refined policy experimentally.</p>
    </section>
  </div>;
}

export function Findings() {
  return <article className="research-page findings">
    <div className="findings-lead">
      <h2>Read efficiency, workflow completion, and write reliability</h2>
      <p>The MacBook studies cover direct MCP, progressive discovery, sandboxed JavaScript, and ToolMode routing. The benchmark explorer keeps each study’s measurement conditions visible.</p>
    </div>
    <section className="method-note">
      <h2>Read routing</h2>
      <p>ToolMode and Search-based MCP both completed 8 of 12 conditions in the final holdout. On the seven conditions both completed, ToolMode used 31.9% fewer total tokens and 29.5% fewer uncached input plus output tokens at the median.</p>
      <a className="findings-link" href="#benchmarks?study=final-holdout">Explore the fresh read holdout ↗</a>
    </section>
    <section className="method-note">
      <h2>Token measurements</h2>
      <p>Total tokens sum the model’s reported prompt and output counts. Uncached plus output subtracts reported cached input. The efficiency chart compares matched successful pairs with measurements for both modes.</p>
      <a className="findings-link" href="#benchmarks?study=router&panel=cache">Explore the cache control ↗</a>
    </section>
    <section className="method-note">
      <h2>Verified writes</h2>
      <p>Write completion requires the intended persisted state, the required tool evidence, and an accurate reply. The updated support store passed all 132 direct probes, including 60 shared-file and simultaneous cross-server checks.</p>
      <a className="findings-link" href="#benchmarks?study=write-reliability&panel=protocol">Explore the write and storage retest ↗</a>
    </section>
    <section className="method-note">
      <h2>Scope</h2>
      <p>Trials use seeded fixtures and local inference. Results describe the checkpoint, workflow, catalog, cache setup, and execution budget displayed in each panel.</p>
    </section>
  </article>;
}
