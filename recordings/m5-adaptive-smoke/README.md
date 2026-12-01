# First MCP Dispatch benchmark

The host chose one of three execution modes before the first inference request. The 24 live attempts used Qwen3.5 4B Q4_K_M on the 24 GB M5 MacBook Air, seed 103, a 16K context, and 10- and 25-tool catalogs. The trials matched the instruction, tool order, fixture, checkpoint, answer schema, and budgets across all four arms. [Router rules and prior work](../../docs/mcp-dispatch.md)

| Strategy | Exact among 6 cases | Median MCP Dispatch minus baseline tokens on jointly exact cases |
| --- | ---: | ---: |
| Traditional MCP | 4 | −6,724 over 4 pairs |
| Search-based MCP | 4 | +997 over 4 pairs |
| Code Mode | 5 | 0 over 5 pairs |
| MCP Dispatch | 5 | — |

The router selected each mode twice. It used direct calls for the two 10-tool lookup and release tasks, Search for those tasks at 25 tools, and Code Mode for both verbose rollups. It made no model request and its longest recorded selection took about 0.20 ms, including schema serialization. The selected engine and fixed arm returned equal outcomes and reported tokens in all six cases.

Direct calls used one fewer model turn on the two 10-tool tasks. Search still used 1,994 and 4,835 fewer tokens because direct calls carried every schema on each turn. At 25 tools the MCP Dispatch Search route saved 13,448 tokens on the deployment lookup and 24,658 on the release comparison relative to Traditional MCP.

The 10-tool verbose rollup succeeded through Code Mode. At 25 tools both MCP Dispatch and fixed Code Mode repeatedly exceeded the guest output byte cap and exhausted their turns. Both Traditional MCP and Search hit the model context limit in both verbose cases. Failed attempts count in the accuracy totals. Token deltas use only pairs with two exact answers and complete runtime usage.

## Follow-up evidence

An offline field projection on the four tool responses in the earlier analytics rollup removed the diagnostic text and preserved the cohort IDs, event names, and exact counts. Serialized response size fell from 142,039 to 4,219 UTF-8 bytes. This measures bytes on archived results. The impact on model accuracy and reported tokens is a separate experiment. [Projection source, breadth trace 27](../m5-business-study/breadth.zip)

The router's preliminary schema threshold fits the available context, and the two 10-tool comparisons show why a threshold calibrated from measured token cost matters. Future held-out tests should evaluate that threshold alongside host-side tool preselection, narrower result views, and feedback that helps generated scripts return a smaller result. This comparison uses three tasks, one checkpoint, and one seed.

## Reproduce

The archive contains all traces, the frozen plan and both comparison reports. Check out the original router revision to repeat the first policy. [Original benchmark code](https://github.com/rohanadepu/CodeModeLab/commit/29ffdc3ff88d6bc357d86ebdfd3f8119c7f534bc) [Trace archive](traces.zip) · [Routing report](report.json) · [Checksum](SHA256SUMS)

```sh
unzip recordings/m5-adaptive-smoke/traces.zip -d results/published-mcp-dispatch
pnpm lab routing-report results/published-mcp-dispatch
pnpm web:recording results/published-mcp-dispatch
pnpm web:dev --host 127.0.0.1
```
