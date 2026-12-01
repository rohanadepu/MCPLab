# CodeModeLab

CodeModeLab studies when small local models benefit from writing JavaScript to orchestrate Model Context Protocol (MCP) tools. The CLI compares traditional calling, progressive discovery, and sandboxed JavaScript over the same seeded APIs. MCP Dispatch is the host-side router that chooses among those three approaches.

The reference machine is an Apple M5 MacBook Air with 24 GB unified memory. The runner uses local Ollama inference and the official MCP TypeScript SDK over stdio. The project ships a local development pilot and replayable trial data.

## Run locally

Install Node.js 24, pnpm 11, and Ollama. Start Ollama if it is not already running, then pull the checkpoints and install the workspace.

```sh
ollama pull qwen3.5:4b-q4_K_M
ollama pull qwen3.5:2b-q4_K_M
pnpm install --frozen-lockfile
pnpm check
pnpm test
```

Run one traditional deployment lookup or compare all three strategies on a follow-up workflow.

```sh
pnpm lab smoke deployment-status qwen3.5:4b-q4_K_M results/deployment-4b.json
pnpm lab compare release-commits qwen3.5:4b-q4_K_M results/releases-4b.json
pnpm lab compare release-commits qwen3.5:2b-q4_K_M results/releases-2b.json
```

The runner uses a 16K context. Set `OLLAMA_URL` for an alternate loopback endpoint, `LAB_SEED` for a fixture and sampling seed, `LAB_CATALOG_SIZE` for tool count, or `LAB_LATENCY_MS` for per-call simulated latency. Choose a new output path for each run. Results include failures. The CLI exits with a nonzero status when any selected strategy fails exact match.

## How the runner works

- The delivery and observability MCP servers publish five read-only operations each. Every strategy makes real MCP calls using the same fixtures, schemas, tool broker, and limits.
- Traditional calling sees all ten tools upfront. Search and Code Mode begin with the same lexical discovery tool. The host reveals structured tools for search and JavaScript function descriptors for Code Mode.
- Tool-call IDs keep the model's native calls and responses paired. The model submits an answer through the same structured tool in each strategy, and an independent fixture query evaluates it.
- Code Mode uses a QuickJS Wasm guest and a short-lived subprocess. Guest JavaScript receives a JSON tool bridge with capability, memory, deadline, and byte limits. The developer runner currently uses this process and Wasm isolation. Container packaging and production hardening are future work.
- The JSON export records catalog listing, discovery, inference, sandbox execution, and individual tool invocations, including their timing and errors. It captures runtime token counters when Ollama supplies them.

## Run the pilot

```sh
pnpm lab pilot experiments/m5-qualification.json results/m5-qualification
pnpm lab pilot experiments/m5-pilot.json results/m5-pilot
```

Use a new output directory for each invocation. The full pilot has 120 warm trials and six cold deployment lookups. It runs serially on one MacBook. Expect the full matrix to take several minutes. Model mismatches, rejected prompts, timeouts, and incorrect answers appear in the exported results.

The output includes the frozen plan, incremental progress, a summary, and one full JSON trace per attempt. Press Ctrl+C once to stop between attempts or cancel the current one. The runner writes an interrupted summary for the attempts it recorded.

The five task levels cover lookup, dependent calls, pagination, joins with retry, and conditional time correlation. Catalogs of 10 through 2,000 tools preserve the ten business operations and add nested, typed read-only distractors across five profiles.

See [the experiment design](docs/experiment-design.md) and [the initial M5 observations](docs/m5-qualification.md).

## Replay the recordings

Export a pilot once it has recorded trials, then start the frontend. Re-export to refresh a snapshot of an in-progress pilot.

```sh
pnpm web:recording results/m5-pilot
pnpm web:benchmarks
pnpm web:dev --host 127.0.0.1
pnpm web:build
```

The frontend fetches each replay trace on demand. Replay opens with MCP Dispatch and MCP Dispatch (frozen) on the same held-out case. Search-based MCP is also available in the 36-trial holdout. Select **Local pilot recording** to inspect a pilot exported with `pnpm web:recording`. The development and build commands generate the holdout replays from the published trace archive.

Benchmarks opens on the performance map, with a point for each execution method and model checkpoint. Choose the axes, study and methods, then turn on matching to compare methods on conditions they share. Matched costs use medians on cases every selected method completed. The study panels contain case-level results, write verification, and protocol probes. Run `pnpm web:benchmarks` to regenerate the checked-in catalog after adding a study. The replay and benchmark export commands use the system `unzip` command.

The static production build is in `apps/web/dist`. Serve that directory over HTTP to replay the recordings. It only needs static assets and never connects to Ollama.

## Search versus Code Mode

Start with the 16-trial matched-controls plan before the larger stress or full sweep. The paired report can also read the original three-strategy pilot.

```sh
pnpm lab pilot experiments/m5-head-to-head-quick.json results/search-code-quick
pnpm lab head-to-head results/search-code-quick
```

See the [45-scenario suite and matched controls](docs/search-vs-code-scenarios.md) and the [answer-format and timeout diagnosis](docs/answer-and-timeout-diagnosis.md).

The matched MacBook retest includes 42 attempts with frozen plans, raw traces, accuracy results, and paired cost measurements. [Read the retest and download the recordings](recordings/m5-matched-study/README.md).

The commerce and product analytics suite adds fourteen scenarios and a two-seed replication panel. [Business benchmark design](docs/business-generalization.md) · [76-trial results and recordings](recordings/m5-business-study/README.md)

The 9B checkpoint was tested against the 4B checkpoint on matched commerce and analytics cases. [Model-size retest](recordings/m5-9b-retest/README.md)

## MCP Dispatch routing

Run `pnpm lab mcp-dispatch deployment-service-by-id` to choose an execution strategy locally. The decision is recorded before the first model call. [Router design and benchmarks](docs/mcp-dispatch.md)

The cross-host comparison ran the same local checkpoint and MCP tasks in CodeModeLab and OpenClaw. [OpenClaw comparison](recordings/m5-openclaw-comparison/README.md)

The write comparison gives both hosts the complete synthetic support MCP catalog and verifies every committed mutation. [Full MCP catalog and write results](recordings/m5-openclaw-writes/README.md)

The frozen-router validation checks held-out reads and recovery after a partially committed write batch. Both hosts use the same answer and workflow scoring. [Validation protocol](docs/validation-panels.md) · [Results and replay archives](recordings/m5-validation/README.md)

The router token study measures repeated schema cost, prompt-cache reuse, and selective upfront tool disclosure across new read scenarios and write controls. [Token breakdown and replay archives](recordings/m5-router-optimization/README.md)

The workflow study uses longer handoff packets for dispatch, finance, releases, analytics, and support, with independent checks of what the tools read and wrote. [Workflow protocol](docs/workflow-validation.md) · [Results and traces](recordings/m5-workflows/README.md)

The write stress study separates agent behavior from MCP transaction behavior with version conflicts, idempotent replay, protected records, and shared-file probes. [Write stress protocol](docs/write-stress.md) · [Results and traces](recordings/m5-write-stress/README.md)

Support writes now use a shared-store lock and a host check of persisted state and required tool evidence. [Verification and store behavior](docs/write-reliability.md) · [Matched retest](recordings/m5-write-reliability/README.md)

The final holdout tested six fresh read workflows with a frozen router and reset model caches. MCP Dispatch and Fixed Search each completed 8 of 12 conditions. MCP Dispatch’s median total token use was 31.9% lower across the seven shared successes. [Final holdout method and evidence](recordings/m5-final-holdout/README.md)
