# Adaptive router token study

The MacBook ran matched MCP trials with Qwen3.5 4B Q4_K_M for reads and Qwen3.5 9B Q4_K_M for writes. Each attempt had a 16,384-token context, a 768-token response limit, eight model requests, and 90 seconds. The frozen router, fixed modes, and candidate used the same tool broker, scoring, seeds, and per-panel catalog settings.

## The release-lookup gap

For the original release lookup, the frozen router estimated that the catalog fit its 2,000-token schema allowance and chose Direct. Ollama received all ten business schemas again after the lookup. The rule checked whether the catalog fit, so it missed the cost of sending it on every turn. Fixed Search paid for an extra discovery turn and then carried two business schemas.

| Mode | Business schemas by request | Prompt tokens by request | Generated tokens | Total tokens |
| --- | --- | --- | ---: | ---: |
| Frozen Adaptive | 10, 10 | 2,341 + 2,427 | 78 | 4,846 |
| Fixed Search | 0, 2, 2 | 474 + 745 + 831 | 107 | 2,157 |
| Adaptive with upfront shortlist | 1, 1 | 585 + 671 | 78 | 1,334 |

The 2,689-token gap between the frozen router and Search consists of 2,718 fewer input tokens and 29 more generated tokens. Search used 55.5% fewer total tokens. The shortlist made two requests and used 72.5% fewer tokens than the frozen router and 38.2% fewer than fixed Search. All three returned the same correct answer. Business schema counts exclude the submission and search controls.

The 30-trial replay covered the release lookup, a 100-tool lookup, and a verbose aggregation across two seeds. Both adaptive versions completed all six cases. Fixed Search and fixed Code Mode each completed four. Fixed Direct completed two. The two adaptive versions made identical choices and spent identical total tokens on the four large-catalog and aggregation cases, so the savings in this panel came from the two release lookups. [Replay scores](ablation-report.json) · [30 traces](ablation.zip)

## Prompt-cache control

The cache-reset panel repeated the release lookup on three seeds and rotated the arm order. All nine attempts completed. Ollama reported zero cached tokens on every first request. The three modes repeated their original total token counts on every seed.

| Mode | Input tokens | Cached input | Generated tokens | Uncached input plus output |
| --- | ---: | ---: | ---: | ---: |
| Frozen Adaptive | 4,768 | 2,337 | 78 | 2,509 |
| Fixed Search | 2,050 | 741 | 107 | 1,416 |
| Refined shortlist | 1,256 | 581 | 78 | 753 |

After subtracting cached input, fixed Search still used 43.6% fewer tokens than the frozen router on this task. The refined shortlist used 70.0% fewer than the frozen router and 46.8% fewer than fixed Search. The figures describe reported token counts. Real compute and billing depend on the inference stack. [Cache-reset scores](cache-report.json) · [Nine traces](cache.zip)

## Broader reads and write checks

The first shortlist exposed up to three schemas based on overlap with the request, within a serialized schema allowance. It kept Search available for missing tools. The existing large-results rule still used Code Mode, and catalogs above 25 tools kept their previous route. The lexical selector received MCP metadata and the user instruction.

The read panel covered 15 new operations, commerce, and analytics scenarios, including lookups with indirect wording, joins, fan-out, paging, a transient error, and verbose logs. Five tasks had an extra seed and catalog condition. The four write conditions included a lost create response, two partially committed batches, and a versioned close-and-comment sequence.

| Mode | Grounded read completions | Joint read success pairs versus first shortlist | First shortlist median total token reduction |
| --- | ---: | ---: | ---: |
| Frozen Adaptive | 17/20 | 17 | 27.0% |
| Fixed Search | 16/20 | 16 | 26.9% |
| First shortlist | 18/20 | | |

The two adaptive modes each had 19 exact read answers before checking required MCP evidence. The first shortlist never lost a grounded completion the frozen router achieved. Tokens still rose from 6,009 to 19,249 on the live issue-by-repository query after it surfaced two archive schemas. On the exact issue lookup it also exposed a broad listing instead of the single-record tool. Those errors motivated a second candidate that discounts unmatched words in tool names and favors exact lookups when the prompt asks for them. [60 broad-read traces](breadth.zip) · [Scores and paired costs](breadth-report.json)

| Mode | Exact write state | Exact state, required workflow, and exact answer | Extra commits |
| --- | ---: | ---: | ---: |
| Frozen Adaptive | 1/4 | 1/4 | 0 |
| Fixed Search | 1/4 | 1/4 | 0 |
| First shortlist | 2/4 | 1/4 | 0 |

The first shortlist completed the close-and-comment workflow. Its create retry produced the correct record and answer in 3,285 tokens, but omitted the required read-back, so it failed the workflow check. The frozen router and fixed Search completed the create workflow using 8,558 tokens each. All three modes failed the two interrupted batches. [12 write traces](writes.zip) · [State and workflow scores](writes-report.json)

## Reproduction

Each archive contains its frozen plan and all traces. Model usage comes from Ollama. Total tokens include cached input. Reports provide cached input and uncached input plus generated output separately. The latter estimates work left after prefix reuse and excludes some costs of servicing cached requests. Warm comparisons can reuse a prompt prefix across neighboring arms. The cache-reset protocol unloads each trial's checkpoint before warming it back up, then permits prefix reuse within that trial. Trials ran serially. Repository checks ran briefly during the study, so elapsed times are descriptive.

```sh
unzip recordings/m5-router-optimization/breadth.zip -d results/published-router-breadth
node src/lab/openclaw-report.ts results/published-router-breadth
```

The plan records the MacBook commit and routing source digest. The GitHub mirrors store matching source trees. [Initial shortlist and replay source](https://github.com/rohanadepu/CodeModeLab/tree/6aa026277d951763e0879e288f965d399a15b79c) · [Expanded scenario source](https://github.com/rohanadepu/CodeModeLab/tree/834c8abbd0afc260e218ab11ddbd443c59af0ed0) · [Refinement and cache-reset source](https://github.com/rohanadepu/CodeModeLab/tree/3b2a1b6cd8257e231f23d1423976def99221cfa5) · [Archive checksums](SHA256SUMS)
