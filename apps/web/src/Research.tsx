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
