# CodeModeLab

CodeModeLab studies when small local models benefit from writing JavaScript to orchestrate Model Context Protocol (MCP) tools. The CLI compares traditional calling, progressive discovery, and sandboxed JavaScript over the same seeded APIs.

The reference machine is an Apple M5 MacBook Air with 24 GB unified memory. The runner uses local Ollama inference and the official MCP TypeScript SDK over stdio. The project is at the development-smoke stage.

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

The runner uses a 16K context. Set `OLLAMA_URL` for an alternate loopback endpoint, `LAB_SEED` for a fixture and sampling seed, or `LAB_LATENCY_MS` for per-call simulated latency. Choose a new output path for each run. Results include failures. The CLI exits with a nonzero status when any selected strategy fails exact match.

## How the runner works

- The delivery and observability MCP servers publish five read-only operations each. Every strategy makes real MCP calls using the same fixtures, schemas, tool broker, and limits.
- Traditional calling sees all ten tools upfront. Search and Code Mode begin with the same lexical discovery tool. The host reveals structured tools for search and JavaScript function descriptors for Code Mode.
- Tool-call IDs keep the model's native calls and responses paired. The model submits an answer through the same structured tool in each strategy, and an independent fixture query evaluates it.
- Code Mode uses a QuickJS Wasm guest and a short-lived subprocess. Guest JavaScript receives a JSON tool bridge with capability, memory, deadline, and byte limits. The developer runner currently uses this process and Wasm isolation. Container packaging and production hardening are future work.
- The JSON export records catalog listing, discovery, inference, sandbox execution, and individual tool invocations, including their timing and errors. It captures runtime token counters when Ollama supplies them.

## Research status

The current CLI runs two deterministic task families against a ten-tool catalog. These runs develop and verify the harness. A controlled scaling suite, additional task families, and a public static replay site come after the smoke stage.

See [the experiment design](docs/experiment-design.md).
