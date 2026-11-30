# Matched Search and Code Mode retest on the M5 MacBook Air

The repaired harness tied at 7/8 exact for both modes. The earlier run scored 5/8 for Search and 3/8 for Code Mode. In the repaired run, Search completed the wide-page deployment audit and Code Mode completed the verbose log rollup. Search hit the 16K context limit on that rollup, and Code Mode exhausted its turns on the wide-page audit.

## Eight matched controls

| Workload | Search | Code Mode |
| --- | --- | --- |
| Dependent release and commit lookup | Exact | Exact |
| Independent release and commit lookup | Exact | Exact |
| Wide deployment pages | Exact | Turn budget |
| Narrow deployment pages | Exact | Exact |
| Compact log rollup | Exact | Exact |
| Verbose log rollup | Context overflow | Exact |
| Incident lookup | Exact | Exact |
| Incident lookup with a transient error | Exact | Exact |

Across the six repaired pairs where both answers were exact, the median paired difference was **5.26 seconds and 1,625 total Ollama tokens lower for Search**. Search finished sooner in four of those pairs. Code Mode finished the compact rollup in 11.90 seconds versus 26.62 seconds for Search and used 4,503 versus 8,705 tokens. Accuracy counts include every attempt. The paired time and token figures use only jointly exact attempts and cannot estimate the cost of running an arbitrary task.

Two originally unstructured Search answers became exact after schema-constrained finalization. Four Code Mode attempts that originally exhausted their turns became exact with the repaired harness. The harness changes were tested together, so these controls measure their combined effect.

## Pagination argument feedback

Both modes answered the previously failing pagination task exactly. Code Mode first sent `service: null` for an optional string. The sandbox surfaced the validation error even though the script caught it. The model omitted the field on its next attempt, fetched four pages, and submitted the correct totals.

## Call latency

The dependent and independent lookup tasks were repeated at 150 ms of added latency per MCP invocation. That added approximately 0.31–0.46 seconds to the sum of tool spans for each attempt. Both modes stayed exact on both tasks. Search finished the dependent lookup sooner at both latency settings, and Code Mode finished the independent lookup sooner at both settings. End-to-end time varied between runs. Two workloads at one added latency level give little evidence about when latency changes the preferred mode.

## Repeated-result feedback

On the recurring-timeout incident analysis, Code Mode repeated a successful call until it exhausted its turn budget. With repeated-result feedback enabled, it stopped after two repeated results, using 3 underlying calls instead of 7 and 7,509 tokens instead of 47,140. Time to stop fell from 36.92 to 13.19 seconds. Both Code Mode attempts failed to solve the task. Search used 6 calls and 38,266 tokens both times and exhausted the turn budget. The guard stays opt-in. A regression test covers recovery from an injected transient tool error.

## Scope and reproduction

All 42 attempts ran serially on the 24 GB M5 MacBook Air with Ollama 0.40.19, Qwen3.5 4B Q4_K_M, and a 16,384-token context. Each matched comparison used one seed fixed by its plan. The workload differences support testing a router on more seeds, models, and catalog sizes before adding it to the default path.

| Archive | Trials | Contents |
| --- | ---: | --- |
| [Original controls](original-controls.zip) | 16 | Original baseline |
| [Repaired controls](repaired-controls.zip) | 16 | Same eight tasks after the repairs |
| [Pagination retest](pagination-retest.zip) | 2 | Optional argument validation and recovery |
| [Latency retest](latency-150ms.zip) | 4 | Matched lookups at 150 ms per call |
| [Progress guard off](progress-guard-off.zip) | 2 | Repeated-result control |
| [Progress guard on](progress-guard-on.zip) | 2 | Same task with feedback enabled |

Each archive contains its frozen plan, progress and summary files, and full JSON traces under `traces/`. The machine-readable report includes per-attempt results and the paired deltas. [Report](report.json) · [Archive checksums](SHA256SUMS)

To replay the repaired controls from the repository root, extract the archive and export it to the local frontend.

```sh
unzip recordings/m5-matched-study/repaired-controls.zip -d results/published-repaired
pnpm lab head-to-head results/published-repaired
pnpm web:recording results/published-repaired
pnpm web:dev --host 127.0.0.1
```
