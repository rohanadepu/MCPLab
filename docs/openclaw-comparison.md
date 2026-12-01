# Comparing CodeModeLab with OpenClaw

The MacBook experiment runs CodeModeLab's MCP Dispatch router, OpenClaw's structured Tool Search, and OpenClaw with QuickJS Code Mode forced. OpenClaw 2026.11.12 runs in a fresh headless session for each trial. Each host calls the same seeded, read-only MCP servers. The isolated OpenClaw configuration exposes only those servers and the selected runtime's discovery or sandbox controls. [OpenClaw agent exec](https://docs.openclaw.ai/cli/agent#agent-exec) · [Tool Search](https://docs.openclaw.ai/tools/tool-search) · [Code Mode](https://docs.openclaw.ai/tools/code-mode/configuration)

The plan uses four cases covering a small issue lookup, a release-set comparison, a verbose log rollup, and a 100-tool inventory lookup. Each arm uses the same Qwen3.5 4B checkpoint, task instruction, fixture, catalog size, expected output schema, context, seed, temperature, and thinking setting. The model stays warm. Runs are serial, with rotating order, an eight-request ceiling, and a 90-second deadline. The pinned third-party host supplies its own tool names, system prompt, output encoding, and execution policies. CodeModeLab receives its structured submit tool. OpenClaw receives the same final schema in the user prompt and returns JSON from its final reply. This measures the deployed host implementations, including those differences.

A loopback relay counts the same Ollama prompt and completion counters for both hosts, including retries. Token totals stay null when a model request returns incomplete usage. The trace separately records the tokens observed in completed requests. A stdio tap records OpenClaw's actual underlying MCP operations. The report shows exact results for all attempts and token and latency comparisons on jointly exact pairs. CLI elapsed time includes OpenClaw launch and cleanup. The model request intervals are also recorded.

## Reproduce locally

Install the pinned OpenClaw package in a dedicated directory. Use Node 24 and the existing local Ollama checkpoint.

```sh
npm install --prefix work/openclaw-runtime --ignore-scripts openclaw@2026.11.12
node src/lab/openclaw-study.ts experiments/m5-openclaw-comparison.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/openclaw-comparison work/openclaw-state
```

Choose new output and scratch directories. Set `OLLAMA_URL` when Ollama listens on an alternate loopback port.

The 12-attempt benchmark is complete. The report includes a strict score and a sensitivity check for a single embedded JSON block. [Results and traces](../recordings/m5-openclaw-comparison/README.md)
