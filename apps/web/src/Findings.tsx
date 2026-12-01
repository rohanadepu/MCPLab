import { useEffect } from "react";
import { color, modeInfo } from "./benchmarkDisplay";
import { DispatchVariants, dispatchGuideUrl } from "./DispatchGuide";
import "./findings.css";

const repository = "https://github.com/rohanadepu/CodeModeLab";
const evidence = (folder: string) => repository + "/tree/main/recordings/" + folder;

const sections = [
  ["setup", "The experiment"],
  ["discovery", "Search and Code Mode"],
  ["mcp-dispatch", "How MCP Dispatch evolved"],
  ["holdout", "The final read holdout"],
  ["writes", "Writes and host comparisons"],
  ["limitations", "Scope and reproduction"],
] as const;

const jump = (section: string) => "#findings?section=" + section;

const highlights = [
  { section: "discovery", title: "The repaired head-to-head", result: "7 / 8 each",
    detail: "Search and Code Mode tied on exact answers. They failed on different workflows." },
  { section: "holdout", title: "The independent read holdout", result: "31.9% fewer tokens",
    detail: "Median paired reduction for MCP Dispatch versus Search-based MCP across seven shared successes." },
  { section: "writes", title: "The storage retest", result: "132 / 132 probes",
    detail: "Direct MCP checks verified receipts, stale revisions, and simultaneous writes." },
];

function RoutingDiagram() {
  return <figure className="report-diagram">
    <div className="report-diagram-entry">Request + available MCP tools</div>
    <div className="report-diagram-line" aria-hidden="true" />
    <div className="report-diagram-router"><strong>MCP Dispatch</strong><span>Host chooses before the first model call</span></div>
    <div className="report-diagram-branches" aria-hidden="true"><i /><i /><i /></div>
    <ul>
      <li style={color(modeInfo("traditional").color)}><strong>Direct</strong><span>Full catalog</span></li>
      <li style={color(modeInfo("search").color)}><strong>Search</strong><span>Reveal tools on demand</span></li>
      <li style={color(modeInfo("code").color)}><strong>Code Mode</strong><span>Run sandboxed JavaScript</span></li>
    </ul>
    <figcaption>Each route reaches the same MCP services.</figcaption>
  </figure>;
}

type ScoreRow = { mode: string; label?: string; values: number[] };

function ScoreFigure({ title, caption, columns, rows, total }: {
  title: string; caption: string; columns: string[]; rows: ScoreRow[]; total: number;
}) {
  return <figure className="report-scores">
    <figcaption><strong>{title}</strong><span>{caption}</span></figcaption>
    <table>
      <thead><tr><th scope="col">Method</th>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const mode = modeInfo(row.mode);
        return <tr key={row.mode} style={color(mode.color)}>
          <th scope="row"><i aria-hidden="true" />{row.label ?? mode.name}</th>
          {row.values.map((value, index) => <td key={columns[index]}>
            <strong>{value}<small> / {total}</small></strong>
            <div className="report-score-track" aria-hidden="true"><span style={{ width: (100 * value / total) + "%" }} /></div>
          </td>)}
        </tr>;
      })}</tbody>
    </table>
  </figure>;
}

export function Findings({ section }: { section: string }) {
  useEffect(() => {
    if (!section) {
      window.scrollTo(0, 0);
      return;
    }
    const target = document.getElementById("report-" + section);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }, [section]);

  return <article className="research-report" aria-labelledby="report-title">
    <header className="report-hero">
      <div className="report-heading">
        <p className="report-kicker">CodeModeLab research findings</p>
        <h1 id="report-title">Search, call, or write code?</h1>
        <p className="report-dek">How small language models use MCP tools, and what changes when the host picks the execution mode before the model starts.</p>
        <div className="report-actions">
          <a className="report-button report-button-primary" href={jump("setup")}>Read the experiment <span aria-hidden="true">↓</span></a>
          <a className="report-button" href="#replay?recording=holdout">Watch a matched replay <span aria-hidden="true">↗</span></a>
        </div>
      </div>
      <RoutingDiagram />
    </header>
    <div className="report-highlights" aria-label="Study highlights">
      {highlights.map(item => <a className="report-highlight" href={jump(item.section)} key={item.section}>
        <strong>{item.result}</strong>
        <span>{item.title} <span aria-hidden="true">↘</span></span>
        <p>{item.detail}</p>
      </a>)}
    </div>

    <div className="report-layout">
      <aside className="report-sidebar">
        <nav aria-label="In this report">
          <h2>In this report</h2>
          {sections.map(([id, label]) => <a key={id} href={jump(id)} aria-current={section === id ? "location" : undefined}>{label}</a>)}
        </nav>
      </aside>
      <div className="report-body">
        <section aria-labelledby="report-setup">
          <h2 id="report-setup" tabIndex={-1}>The experiment</h2>
          <p>Giving a model every tool schema makes calls straightforward, but large catalogs take up space on every turn. Search reduces that upfront load at the cost of discovery turns. Code Mode lets the model write a short JavaScript program that can fetch, combine, or filter records before returning a result. We wanted to know when that extra flexibility pays off on a small model.</p>
          <div className="report-protocol">
            <dl>
              <div><dt>Machine</dt><dd>Apple M5 MacBook Air, 24 GB</dd></div>
              <div><dt>Local models</dt><dd>Qwen3.5 2B, 4B, and 9B via Ollama</dd></div>
              <div><dt>Workflows</dt><dd>Deployments, commerce, analytics, incidents, and support writes</dd></div>
              <div><dt>Evidence</dt><dd>Seeded fixtures, actual MCP calls, archived plans, and per-run traces</dd></div>
            </dl>
          </div>
          <p>For strategy comparisons, the runner matched the task, checkpoint, fixture seed, catalog, and budget. Other panels varied those settings to test how sensitive the results were. Early read panels scored exact answers. Later workflow panels also checked required tool evidence, and write panels verified persisted state.</p>
          <p className="report-evidence"><a href={repository + "/blob/main/docs/experiment-design.md"}>Read the experiment protocol</a> <a href="#benchmarks">Explore all benchmark panels</a></p>
        </section>

        <section aria-labelledby="report-discovery">
          <h2 id="report-discovery" tabIndex={-1}>Search and Code Mode solve different problems</h2>
          <p>The initial run favored Search. Once the harness could recover from malformed final answers and surface sandbox errors, both strategies improved.</p>
          <ScoreFigure title="The harness changed the accuracy result" caption="Eight matched read cases in each pass. Scores count exact answers."
            columns={["Original", "After repairs"]} total={8} rows={[
              { mode: "search", values: [5, 7] },
              { mode: "code", values: [3, 7] },
            ]} />
          <p>Search finished a median 5.26 seconds sooner and used 1,625 fewer total tokens across the six repaired cases both methods solved. Code Mode’s advantage appeared when data got large. It finished the verbose log rollup after reducing records inside the sandbox, where Search hit the 16K context limit. Search handled the wide-page audit where Code Mode ran out of turns.</p>
          <p>The traces also separated infrastructure problems from model behavior. The original JavaScript wrapper sometimes discarded the script’s last expression. Across four early wall-time failures, model requests took nearly the full 90 seconds while sandbox work took under a second in each case.</p>
          <p>The 9B retest raised exact answers from 9/18 to 11/18 across the same selected conditions. It also took a median 8.24 seconds longer on the seven cases both checkpoints solved. In the 100-tool inventory case, both checkpoints missed the live-stock tool. That failure began at discovery, before either could finish the reasoning.</p>
          <p className="report-evidence"><a href="#benchmarks?study=matched&panel=repaired-controls">Repaired controls</a> <a href={repository + "/blob/main/docs/answer-and-timeout-diagnosis.md"}>Timeout diagnosis</a> <a href={evidence("m5-9b-retest")}>Model-size evidence</a></p>
        </section>

        <section aria-labelledby="report-mcp-dispatch">
          <h2 id="report-mcp-dispatch" tabIndex={-1}>How MCP Dispatch evolved</h2>
          <p>The first shortlist is version two of MCP Dispatch. It added a new way to start a Search run by showing the model a few likely tools before its first request. The current MCP Dispatch keeps that idea and uses a more selective ranking. The frozen version supplies the original routing baseline.</p>
          <DispatchVariants />
          <figure className="report-example">
            <figcaption><strong>An exact issue lookup in a 25-tool catalog</strong><span>Same checkpoint and fixture seed 306. The two policies ran in separate warm passes.</span></figcaption>
            <div>
              <div style={color(modeInfo("mcp-dispatch-v2").color)}>
                <span>First shortlist exposed</span><code>list_issues</code><strong>4 model calls · 4,888 tokens</strong>
              </div>
              <div style={color(modeInfo("mcp-dispatch-v3").color)}>
                <span>Refined shortlist exposed</span><code>get_issue</code><strong>2 model calls · 1,341 tokens</strong>
              </div>
            </div>
          </figure>
          <p>Showing a broad listing early can send the model through an extra discovery step. The refined ranking promotes a precise lookup when the request asks for a specific record. The default CLI uses the refined shortlist on read-only catalogs and the frozen routing rules on catalogs with writable or unmarked tools.</p>
          <p className="report-evidence"><a href="#benchmarks?study=router&panel=breadth">First shortlist trials</a> <a href="#benchmarks?study=router&panel=refined">Refined replay</a> <a href={dispatchGuideUrl}>Routing rules</a></p>
          <h3>Long handoffs changed what the router picked up</h3>
          <p>The handoff study expanded four short requests into roughly 1,000-word packets. Background references to events and counts sent the warehouse request down the Code Mode route. In a follow-up on the same four packets, routing from the explicitly marked request raised MCP Dispatch from two to three completions. The model still read the full packet. This was a diagnostic rerun on those four tasks.</p>
          <p className="report-evidence"><a href="#benchmarks?study=workflows&panel=routing-control">Long-prompt routing control</a></p>
        </section>

        <section aria-labelledby="report-holdout">
          <h2 id="report-holdout" tabIndex={-1}>The final read holdout</h2>
          <p>We froze the policy and ran six fresh workflows with two seeds each. The three methods used Qwen3.5 4B with a 32K context and a 90-second deadline. The runner reset the model cache before each trial. Ollama reported zero cached tokens on all 36 first requests.</p>
          <ScoreFigure title="Completed workflows" caption="Each method attempted the same 12 conditions. Completion required an exact answer and the expected tool evidence."
            columns={["Completed"]} total={12} rows={[
              { mode: "mcp-dispatch-v3", values: [8] },
              { mode: "search", values: [8] },
              { mode: "mcp-dispatch", values: [7] },
            ]} />
          <p>Across the seven cases both methods completed, the median paired savings for MCP Dispatch were 31.9% in total tokens, 29.5% in uncached input plus generated tokens, and 2.74 seconds in elapsed time. MCP Dispatch completed one additional refund reconciliation, while Search completed one incident review that MCP Dispatch missed. Every method missed both stock-allocation cases.</p>
          <p className="report-evidence"><a href="#replay?recording=holdout">Watch the holdout replays</a> <a href="#benchmarks?study=final-holdout">Compare the scores</a> <a href={evidence("m5-final-holdout")}>Plan, report, and raw traces</a></p>
        </section>

        <section aria-labelledby="report-writes">
          <h2 id="report-writes" tabIndex={-1}>Write reliability and host comparisons</h2>
          <p>A write workflow can sound finished while a ticket remains open. The CodeModeLab verifier checks the persisted result and the required sequence of tool calls before accepting the answer. It rejected three false close claims and one batch claim that lacked required workflow evidence in the 30-trial retest.</p>
          <ScoreFigure title="Persisted state and completion can diverge" caption="Latest matched write retest. Each method attempted ten conditions."
            columns={["Exact state", "Complete workflow"]} total={10} rows={[
              { mode: "mcp-dispatch", values: [7, 6] },
              { mode: "mcp-dispatch-v3", label: "Experimental MCP Dispatch", values: [9, 7] },
              { mode: "openclaw-search", values: [9, 6] },
            ]} />
          <p>All 132 direct storage probes passed after the store changes, including simultaneous checks across server processes. The model-driven completion counts stayed where they were before the retest. The storage probes and the agent workflow scores measure different layers of reliability.</p>
          <p>In the separate four-workflow read comparison with OpenClaw, the CodeModeLab router scored 3/4 and OpenClaw Search scored 1/4 with strict final JSON. Accepting one correct JSON block inside a reply brought OpenClaw Search to 3/4. The comparison measures complete host implementations, including their tool interfaces and answer formats.</p>
          <p className="report-evidence"><a href="#benchmarks?study=write-reliability">Write retest</a> <a href="#benchmarks?study=write-reliability&panel=protocol">Direct storage checks</a> <a href={evidence("m5-openclaw-comparison")}>OpenClaw comparison</a></p>
        </section>

        <section aria-labelledby="report-limitations">
          <h2 id="report-limitations" tabIndex={-1}>Scope and reproduction</h2>
          <p>The strongest result is lower median token use at equal completion against Search on the read holdout. That result covers six synthetic workflows, two seeds, one 4B checkpoint, and one machine. The write studies give stronger evidence for checking and rejecting incomplete writes than for higher agent completion. Production latency, other model families, and broader workflow mixes would need their own measurements.</p>
          <p>Total tokens include cached input. The uncached measure subtracts reported cached input tokens before adding generated tokens. Completion rates count all attempts. Paired cost comparisons use shared successes with the needed measurements. Use the benchmark map’s matched-conditions filter when comparing methods across studies.</p>
          <div className="report-reproduce">
            <h3>Regenerate the holdout report</h3>
            <p>From the repository root, extract the published recordings and score them again.</p>
            <pre><code>{"mkdir -p results/read-holdout\nunzip recordings/m5-final-holdout/traces.zip -d results/read-holdout\nnode src/lab/openclaw-report.ts results/read-holdout"}</code></pre>
          </div>
          <p className="report-evidence"><a href={repository}>Source and instructions</a> <a href={evidence("m5-final-holdout")}>Archive and checksum</a> <a href="#benchmarks?study=router&panel=cache">Prompt-cache control</a> <a href="#benchmarks">Full benchmark explorer</a></p>
        </section>
      </div>
    </div>
  </article>;
}
