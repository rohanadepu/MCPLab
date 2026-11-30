# Search and Code Mode on commerce and product analytics

This study adds 14 workflows and pairs Search with Code Mode on the same synthetic data, catalog, checkpoint, and budget. The five runs contain 76 attempts on the 24 GB M5 MacBook Air with Ollama 0.40.19. See the design for how the breadth screen, repeated workloads, and context check fit together. [Experiment design](../../docs/business-generalization.md)

## Fourteen new workflows

| Workflow | Search | Code Mode |
| --- | --- | --- |
| Current customer tier | Exact | Exact |
| Latest shipped order | Exact | Exact |
| Order line subtotal | Exact | Exact |
| Refund ledger | Exact | Exact |
| Live inventory across two warehouses | Exact | Exact |
| Fulfillment shortfalls | Incorrect | Incorrect |
| Paged order audit | Incorrect | Stalled retries |
| Official metric definition | Exact | Exact |
| Control cohort for a named experiment | Exact | Exact |
| Change in daily signups | Exact | Exact |
| Compare signup conversion rates | Exact | Exact |
| Signup totals for four cohorts | Exact | Incorrect |
| Activation counts with compact records | Incorrect | Exact |
| Activation counts with verbose records | Context overflow | Exact |

On the 4B checkpoint with a 25-tool catalog, Search scored **10/14** and Code Mode scored **11/14**. Both solved nine workloads. Search alone solved one, Code Mode alone solved two, and neither solved two. Among the nine jointly correct pairs, Search finished faster in seven and was a median **1.17 seconds faster**, with a median difference of one fewer runtime-reported token.

- For inventory across two warehouses, Code Mode made four calls and finished in about 15 seconds. Search made nine calls and recovered after using archived snapshots and a forecast. Both answers were correct. Both modes used stale or modeled data and missed the separate fulfillment shortfall.
- For order pagination, Search stopped after the first paid-orders page and missed one order. Code Mode supplied `null` and then an empty string as cursors, repeating invalid requests.
- For signup totals across four cohorts, Code Mode fetched all four correct datasets. Its script used the cohort ID at the wrong response level and wrote all totals to the same key. Search kept the four results distinct.
- For activation counts, Code Mode counted events in JavaScript and returned a compact result. Search missed one count with the compact records and hit the 16K context limit with the verbose records. The compact and verbose workloads have the same answers.

## Seed, catalog, and checkpoint repeats

| Warm 16K condition | Search exact | Code Mode exact | Both exact |
| --- | ---: | ---: | ---: |
| 4B, seed 7, 25 tools | 3/5 | 5/5 | 3 |
| 4B, seed 7, 100 tools | 2/5 | 4/5 | 2 |
| 4B, seed 42, 25 tools | 3/5 | 4/5 | 3 |
| 4B, seed 42, 100 tools | 2/5 | 4/5 | 2 |
| 2B, seed 7, 25 tools | 2/5 | 3/5 | 1 |

Each row repeats the same five selected workflows. The first row overlaps the 14-workflow run. Code Mode had seven exclusive exact answers across the four 4B conditions. Six of those seven came from the two activation workloads. The 2B checkpoint also solved both activation tasks in Code Mode. At seed 7 with 25 tools, both modes passed inventory on 4B and Code Mode finished sooner. On 2B, Search passed and Code Mode stalled.

Across both seeds at 100 tools, the required live inventory tool was absent from every discovery result in the four inventory attempts. Both modes tried snapshots or forecasts. In the seed-42, 25-tool pair both modes reached live inventory. Search exhausted its turn budget and Code Mode returned the wrong aggregation. The catalog effect in this workload exposes a failure mode of the shared lexical retriever.

## Context check

| 4B verbose activation count, 25 tools | Search at 16K | Search at 32K | Code Mode at 32K |
| --- | --- | --- | --- |
| Seed 7 | Context overflow | Model-stage timeout at 90 seconds | Exact in 9.43 seconds |
| Seed 42 | Context overflow | Exact in 78.21 seconds | Exact in 9.18 seconds |

Code Mode solved the verbose task in all five 16K pairs and both 32K pairs. Search hit the context limit in all five 16K pairs. At 32K the large response fit. The seed-7 Search attempt then spent about 79 seconds in its final model request before reaching the fixed trial cap. At seed 42, Search spent 68 seconds in its final request and submitted an exact answer. In the compact control, Search got seed 42 right at both context sizes and miscounted seed 7 at both. Code Mode solved both compact controls at both context sizes.

## Scope and reproduction

The results cover two Qwen3.5 checkpoints, seeded synthetic records, one shared lexical retriever, and one attempt per strategy in each cell. A seed changes both generated records and model sampling. The five repeated workloads were chosen in advance and include two payload controls. Their scores describe those workloads. Use the breadth score for the 14-workflow comparison.

| Archive | Attempts |
| --- | ---: |
| [Breadth screen](breadth.zip) | 28 |
| [Seed 42, both catalog sizes](seed-catalog.zip) | 20 |
| [Seed 7, 100 tools](catalog-control.zip) | 10 |
| [2B checkpoint](checkpoint.zip) | 10 |
| [32K context](context.zip) | 8 |

Each ZIP contains the frozen plan, progress and summary files, paired report, and raw JSON traces. The analysis verifies pair identity, checkpoint and fixture conditions, and the paired scores before regenerating the cross-run report. [Cross-run report](report.json) · [Archive checksums](SHA256SUMS)

From the repository root, regenerate the report or export the breadth replay.

```sh
python3 recordings/m5-business-study/summarize.py
unzip recordings/m5-business-study/breadth.zip -d results/published-business
pnpm lab head-to-head results/published-business
pnpm web:recording results/published-business
pnpm web:dev --host 127.0.0.1
```
