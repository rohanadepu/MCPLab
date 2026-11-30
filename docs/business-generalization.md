# Testing Search and Code Mode on commerce and product analytics

The business suite adds fourteen tasks backed by two read-only MCP servers. It covers current account and metric lookups with plausible distractors, order pages, independent warehouse and cohort reads, dependent lookups, integer monetary arithmetic, ratio comparisons, and activation counts over compact and verbose records. The activation workloads share the prompt, event names, expected answer, and tool schemas. The detailed record text changes.

Each business catalog contains ten functional operations plus synthetic distractors. Delivery and observability use their original catalog of tools and distractors. Within a pair the two arms have the same model, checkpoint, seed, tool order, answer schema, budgets, and fixture. The planner alternates the strategy order across the task list in each run. The M5 MacBook Air runs one attempt at a time, with a warm model, a 768-token output cap, and no synthetic latency. The breadth and anchor comparisons use a 16K context.

## MacBook matrix

| Plan | Scenarios | Checkpoint | Seeds | Catalog sizes | Attempts |
| --- | ---: | --- | --- | --- | ---: |
| `m5-business-breadth` | 14 | Qwen3.5 4B | 7 | 25 | 28 |
| `m5-business-seed-catalog` | 5 anchors | Qwen3.5 4B | 42 | 25, 100 | 20 |
| `m5-business-catalog-control` | 5 anchors | Qwen3.5 4B | 7 | 100 | 10 |
| `m5-business-checkpoint` | 5 anchors | Qwen3.5 2B | 7 | 25 | 10 |
| `m5-business-context` | 2 payload controls, 32K context | Qwen3.5 4B | 7, 42 | 25 | 8 |

The five anchors were selected before the run. They cover refund arithmetic, independent inventory reads, the named experiment lookup, and the matched compact and verbose activation counts. The 4B anchor results form a two-seed by two-catalog grid. The 2B checkpoint comparison uses only the 25-tool catalog at seed 7.

Accuracy uses every completed pair, including budget failures and invalid answers. Count Search-only and Code-only correct answers separately from ties. Compare latency, model turns, and runtime-reported tokens only where both arms are exact. Report the 14-scenario breadth run separately from the repeated-anchor panel so the anchors cannot outweigh the other workloads. Estimates are descriptive because the matrix reuses tasks, fixture generators, and one model family.

```sh
pnpm lab pilot experiments/m5-business-breadth.json results/business-breadth
pnpm lab head-to-head results/business-breadth
```

Run the other plan files with new result directories. Use the same Ollama model digests when reproducing a matched run.

The 32K check repeats the two activation workloads with the same fixture, checkpoint, catalog, and 90-second cap. [Findings and raw traces](../recordings/m5-business-study/README.md)
