# Qwen3.5 9B versus 4B on the M5 MacBook Air

This retest ran the open-weight Qwen3.5 9B Q4_K_M checkpoint locally and matched each of its 18 attempts to an archived 4B attempt. The comparisons use the same read-only MCP tools, prompts, fixtures, catalog order, strategy order, context limits, and wall-time budget. Both checkpoints ran through Ollama 0.40.19 with thinking disabled and temperature zero. [Checkpoint and license](https://ollama.com/library/qwen3.5:9b-q4_K_M) · [Matched study design](../../docs/model-size-retest.md)

## Six workflows at 16K and 25 tools

| Workflow | 4B Search | 9B Search | 4B Code Mode | 9B Code Mode |
| --- | --- | --- | --- | --- |
| Inventory across warehouses | Exact | Incorrect | Exact | Exact |
| Fulfillment shortfall | Incorrect | Exact | Incorrect | Turn budget |
| Paged order audit | Incorrect | Exact | Stalled retries | Exact |
| Signup totals for four cohorts | Exact | Exact | Incorrect | Exact |
| Compact activation rollup | Incorrect | Incorrect | Exact | Exact |
| Verbose activation rollup | Context overflow | Context overflow | Exact | Exact |

The 9B checkpoint improved accuracy from **5/12 to 8/12** in this group. Four previously failed attempts became exact, and one previously exact attempt became incorrect.

- Search followed all four order pages and gave the correct audit. Code Mode initially passed a null cursor, used the validation feedback to omit it on the first page, then followed the returned cursors.
- Code Mode fixed the signup aggregation by keeping each cohort's total separate.
- For fulfillment, 9B Search found live stock and used it. 9B Code Mode called an archived snapshot and repeated successful scripts until its turn budget ran out.
- For inventory, 9B Search made all four correct tool calls and then returned 14 available units for tote-olive. The correct count was 13.
- The verbose rollup still exceeded Search's 16K context. Code Mode counted locally and returned the four totals.

## Discovery at 100 tools

Both strategies failed the inventory case with both checkpoints. The 9B searches returned several warehouse forecasts and never revealed `get_stock_level`. At 25 tools both 9B strategies had found that operation. The 100-tool traces preserve the queries and returned candidates.

## Context at 32K

| Seed 42 activation rollup | 4B Search | 9B Search | 4B Code Mode | 9B Code Mode |
| --- | --- | --- | --- | --- |
| Compact | Exact, 33.57 s | Exact, 67.76 s | Exact, 12.68 s | Exact, 23.06 s |
| Verbose | Exact, 78.21 s | Model-stage timeout, 90 s | Exact, 9.18 s | Exact, 16.86 s |

On the verbose rollup, 4B Search requested all four cohorts in one model turn. 9B Search requested one cohort per turn, elapsed inference time accumulated, and it reached the trial cap after three fetches. Code Mode completed both verbose runs with compact results.

## Matched totals

| Strategy | 4B exact | 9B exact | Newly exact on 9B | Regressions on 9B |
| --- | ---: | ---: | ---: | ---: |
| Search | 4/9 | 4/9 | 2 | 2 |
| Code Mode | 5/9 | 7/9 | 2 | 0 |
| Both strategies | 9/18 | 11/18 | 4 | 2 |

In the seven same-workflow, same-strategy comparisons where both models were exact, 9B took a median 8.24 seconds longer. The reported median token difference in those comparisons was 59 additional tokens for 9B. These trials target previously observed failures and use one attempt per checkpoint and strategy in each condition. The fixed budgets are part of the result.

## Recordings

- [Six workflows, 12 attempts](workflows.zip)
- [100-tool discovery, 2 attempts](discovery.zip)
- [32K context, 4 attempts](context.zip)

The archives contain the frozen plans and JSON traces. The comparison script reads both these archives and the original 4B recordings, validates the matched conditions, and regenerates the report. [Report](report.json) · [Archive checksums](SHA256SUMS)

```sh
python3 recordings/m5-9b-retest/summarize.py
```
