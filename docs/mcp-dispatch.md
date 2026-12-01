# MCP Dispatch

MCP Dispatch is CodeModeLab's host-side router. It chooses Direct, Search, or Code Mode before the first model request. The host makes the decision locally using the user's instruction, the permitted MCP tool metadata and schema sizes, and the requested model limits. The episode records the selected strategy, reason, catalog estimate, decision time, and any tool names exposed up front.

## What the benchmark labels mean

| Label | Routing policy |
| --- | --- |
| MCP Dispatch (frozen) | The original rules, held fixed as a comparison baseline. The host still chooses a route for each task. It uses the whole catalog for Direct or starts with discovery in Search and Code Mode. |
| MCP Dispatch (first shortlist) | The first policy to expose up to three likely tools at the start of eligible small-catalog requests. It scores word overlap with tool names and descriptions and keeps Search available. |
| MCP Dispatch | The refined shortlist narrows which tools are exposed, penalizes unmatched terms in tool names, and favors single-record lookups when the prompt asks for one. |

On the 25-tool issue lookup, the first shortlist exposed `list_issues`. The refined policy exposed `get_issue`, letting the model call the requested lookup immediately. [Recorded comparison](../recordings/m5-router-optimization/README.md#refined-read-routing)

`pnpm lab mcp-dispatch` uses the refined policy when every advertised tool is annotated as read-only. For catalogs up to 25 tools, it can expose up to three relevant schemas immediately and keep Search available for anything else. The selector weighs matching words, penalizes extra words in tool names, and favors record lookups when the request asks for a specific ID. Large-catalog and verbose aggregation routes follow the frozen policy. Catalogs with writable tools or missing read-only annotations also follow the frozen policy. [Token study and replay archives](../recordings/m5-router-optimization/README.md)

## Frozen policy

1. Route requests that mention log, event, telemetry, or diagnostic aggregation over a set to Code Mode.
2. Use Traditional MCP if the catalog estimate fits one quarter of the context remaining after reserving the output allowance, capped at 2,000 estimated tokens.
3. Use Search-based MCP for other catalogs.

The catalog estimate is UTF-8 schema bytes divided by four and rounded up. Runtime-reported tokens measure actual cost. The 2,000-token cap is provisional. It routes the full schemas from both ten-tool smoke cases to Search after their measured token results. The initial rule uses task words as hints for likely payload size. Identical prompts can produce different response sizes. The route runs once per episode, using the same discovery, tool broker, and sandbox as the fixed arms. It receives no fixture, expected answer, task ID, or list of scored tools.

## Existing systems

- OpenClaw can enable Code Mode automatically based on the model's declared compatibility. Its regular Tool Search defers tools and can be turned off for direct exposure. [Configuration](https://docs.openclaw.ai/tools/code-mode/configuration) · [Tool Search](https://docs.openclaw.ai/tools/tool-search)
- Claude supports direct and programmatic callers and deferred discovery. Claude can select permitted callers during its tool use. [Advanced tool use](https://www.anthropic.com/research/advanced-tool-use) · [Caller controls](https://platform.claude.com/docs/en/agents-and-tools/tool-use/programmatic-tool-calling)
- The open-source `code-mode-mcp` benchmark lets the model choose between simultaneously exposed direct tools and a JavaScript executor, with routing guidance. It measures the overhead of exposing both. [Guided hybrid benchmark](https://github.com/tmustier/code-mode-mcp/blob/main/docs/benchmarks/2026-07-direct-tools-and-code-mode.md)
- Cloudflare exposes direct tool access and progressive Code Mode connectors. FastMCP supplies a configurable discovery and execution transform. [Cloudflare MCP connectors](https://developers.cloudflare.com/agents/tools/codemode/mcp/) · [FastMCP Code Mode](https://gofastmcp.com/docs/servers/transforms/code-mode)
- The decision-layer MCP study evaluates host preselection and execution constraints as well as Code Mode. Its decision layers choose tool subsets and call shape. [Decision models and Code Mode](https://arxiv.org/abs/2611.19123)

These systems overlap with parts of the experiment. The CodeModeLab question is whether a local host decision based on each task and its catalog size can save tokens with comparable accuracy on the same small-model workloads.

## Try it

```sh
pnpm lab mcp-dispatch deployment-service-by-id
LAB_ROUTING_POLICY=frozen pnpm lab mcp-dispatch deployment-service-by-id
LAB_CATALOG_SIZE=25 pnpm lab mcp-dispatch deployment-service-by-id
pnpm lab pilot experiments/m5-mcp-dispatch-smoke.json results/mcp-dispatch-smoke
pnpm lab routing-report results/mcp-dispatch-smoke
```

The smoke plan runs the MCP Dispatch arm and all three fixed arms over a lookup, a commit-set comparison, and a verbose event rollup with 10- and 25-tool catalogs. The plan rotates the arm order and uses one new seed. Compare exact answers over all recorded matched groups. Compare measured tokens and time on jointly exact pairs and report the number of pairs. A single run per case checks the integration and provides a first descriptive result.

The smoke plan is complete. [Results and all 24 traces](../recordings/m5-adaptive-smoke/README.md)

New benchmark plans use `mcp-dispatch` for the frozen baseline, `mcp-dispatch-v2` for the first shortlist, and `mcp-dispatch-v3` for the refined study arm. Published traces retain the IDs recorded at the time. Replay and the report commands still read older IDs. The original `pnpm lab route` and `pnpm lab toolmode` commands are aliases for `pnpm lab mcp-dispatch`.

## Additional tests

- Compare model-initiated search with host-side semantic preselection and progressive search with a separate exact schema read. Measure required-tool recall before inference and downstream exact accuracy on the live inventory and release ambiguities. [Semantic preselection](https://arxiv.org/abs/2505.03275) · [FastMCP Tool Search](https://gofastmcp.com/docs/servers/transforms/tool-search)
- Give structured callers a read-only endpoint with field projection or native aggregation. Retain the current verbose endpoint and compare both with identical ground truth. This tests whether reducing the tool output can recover the Code Mode benefit through a conventional call.
- Compare routing to all fixed arms across unseen prompts, two checkpoints, seeds, and larger catalogs. Separate uniformly sampled workload results from targeted diagnostics. Count timeouts and measure routing cost. Add a hindsight best exact arm as an upper bound on what this mode selection could achieve.
- Evaluate a host-approved reusable workflow for repeated aggregations. Saved snippets amortize generation over recurring work. [Cloudflare Code Mode](https://developers.cloudflare.com/agents/tools/codemode/)

## Follow-up plans

The token-cutoff and output-recovery plans repeat three smoke cases after lowering the direct schema allowance and surfacing oversized sandbox results as a retryable correction. Identical failed scripts receive the original reduction guidance without reissuing their tool calls. The lean-catalog plan checks an input-only catalog on a separate lookup and seed. Each plan compares all four arms. The repeated cases measure changes against the original run. The lean-catalog case checks a separate regime.

The follow-up completed all 16 attempts. [Follow-up results and traces](../recordings/m5-adaptive-refined/README.md)
