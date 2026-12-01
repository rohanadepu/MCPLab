# MCP Dispatch token study

The MacBook ran 135 MCP trials with Qwen3.5 4B Q4_K_M for reads and Qwen3.5 9B Q4_K_M for writes. Each attempt had a 16,384-token context, a 768-token response limit, eight model requests, and 90 seconds. The frozen router, fixed modes, and candidates used the same tool broker, scoring, seeds, and per-panel catalog settings.

## The release-lookup gap

For the original release lookup, the frozen router estimated that the catalog fit its 2,000-token schema allowance and chose Direct. Ollama received all ten business schemas again after the lookup. The rule checked whether the catalog fit, so it missed the cost of sending it on every turn. Fixed Search paid for an extra discovery turn and then carried two business schemas.

| Mode | Business schemas by request | Prompt tokens by request | Generated tokens | Total tokens |
| --- | --- | --- | ---: | ---: |
| MCP Dispatch (frozen) | 10, 10 | 2,341 + 2,427 | 78 | 4,846 |
| Fixed Search | 0, 2, 2 | 474 + 745 + 831 | 107 | 2,157 |
| MCP Dispatch (first shortlist) | 1, 1 | 585 + 671 | 78 | 1,334 |

The 2,689-token gap between the frozen router and Search consists of 2,718 fewer input tokens and 29 more generated tokens. Search used 55.5% fewer total tokens. The shortlist made two requests and used 72.5% fewer tokens than the frozen router and 38.2% fewer than fixed Search. All three returned the same correct answer. Business schema counts exclude the submission and search controls.

The 30-trial replay covered the release lookup, a 100-tool lookup, and a verbose aggregation across two seeds. Both MCP Dispatch versions completed all six cases. Fixed Search and fixed Code Mode each completed four. Fixed Direct completed two. The two MCP Dispatch versions made identical choices and spent identical total tokens on the four large-catalog and aggregation cases, so the savings in this panel came from the two release lookups. [Replay scores](ablation-report.json) · [30 traces](ablation.zip)

## Prompt-cache control

The cache-reset panel repeated the release lookup on three seeds and rotated the arm order. All nine attempts completed. Ollama reported zero cached tokens on every first request. The three modes repeated their original total token counts on every seed.

| Mode | Input tokens | Cached input | Generated tokens | Uncached input plus output |
| --- | ---: | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 4,768 | 2,337 | 78 | 2,509 |
| Fixed Search | 2,050 | 741 | 107 | 1,416 |
| Refined shortlist | 1,256 | 581 | 78 | 753 |

After subtracting cached input, fixed Search still used 43.6% fewer tokens than the frozen router on this task. The refined shortlist used 70.0% fewer than the frozen router and 46.8% fewer than fixed Search. The figures describe reported token counts. Real compute and billing depend on the inference stack. [Cache-reset scores](cache-report.json) · [Nine traces](cache.zip)

## Broader reads and write checks

The first shortlist exposed up to three schemas based on overlap with the request, within a serialized schema allowance. It kept Search available for missing tools. The existing large-results rule still used Code Mode, and catalogs above 25 tools kept their previous route. The lexical selector received MCP metadata and the user instruction.

The read panel covered 15 new operations, commerce, and analytics scenarios, including lookups with indirect wording, joins, fan-out, paging, a transient error, and verbose logs. Five tasks had an extra seed and catalog condition. The four write conditions included a lost create response, two partially committed batches, and a versioned close-and-comment sequence.

| Mode | Grounded read completions | Joint read success pairs versus first shortlist | First shortlist median total token reduction |
| --- | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 17/20 | 17 | 27.0% |
| Fixed Search | 16/20 | 16 | 26.9% |
| First shortlist | 18/20 | | |

The two MCP Dispatch versions each had 19 exact read answers before checking required MCP evidence. The first shortlist never lost a grounded completion the frozen router achieved. Tokens still rose from 6,009 to 19,249 on the live issue-by-repository query after it surfaced two archive schemas. On the exact issue lookup it also exposed a broad listing instead of the single-record tool. Those errors motivated a second candidate that discounts unmatched words in tool names and favors exact lookups when the prompt asks for them. [60 broad-read traces](breadth.zip) · [Scores and paired costs](breadth-report.json)

| Mode | Exact write state | Exact state, required workflow, and exact answer | Extra commits |
| --- | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 1/4 | 1/4 | 0 |
| Fixed Search | 1/4 | 1/4 | 0 |
| First shortlist | 2/4 | 1/4 | 0 |

The first shortlist completed the close-and-comment workflow. Its create retry produced the correct record and answer in 3,285 tokens, but omitted the required read-back, so it failed the workflow check. The frozen router and fixed Search completed the create workflow using 8,558 tokens each. All three modes failed the two interrupted batches. [12 write traces](writes.zip) · [State and workflow scores](writes-report.json)

## Refined read routing

The refined router completed **19 of 20** conditions on the second pass. It retained every grounded completion achieved by the frozen router, fixed Search, and the first shortlist. The joint comparisons match the same task, catalog size, fixture seed, schema mode, checkpoint, and limits across two passes. The comparators ran together with rotating arm order in the first pass. The second pass reran only the refined router.

| Comparator | Completed | Joint completions | Refined median total token reduction | Shared cases with lower, equal, or higher token cost |
| --- | ---: | ---: | ---: | --- |
| MCP Dispatch (frozen) | 17/20 | 17 | 42.2% | 13 lower, 4 equal, 0 higher |
| Fixed Search | 16/20 | 16 | 41.9% | 11 lower, 5 equal, 0 higher |
| First shortlist | 18/20 | 18 | 0.0% | 5 lower, 10 equal, 3 higher |

The issue-by-repository query fell to 4,114 tokens after the two archive schemas dropped off the shortlist. The exact issue lookup at 25 tools fell from 4,888 to 1,341 tokens. The refined router also exposed both tools for the independent rollout and issue lookup, reducing that 25-tool condition from 6,678 to 1,699 tokens. All methods missed the same 100-tool warehouse lookup.

The warm passes estimate different cache reuse. The median paired uncached input plus output was 0.25% higher than MCP Dispatch (frozen) and 15.7% higher than fixed Search. The cache-reset result isolates a real improvement on the release lookup. The broader replay measures total prompt footprint and completion rates under warm conditions. The refined host decision took under 0.6 ms in every broad trial.

The CLI uses the refined policy on catalogs whose permitted tools are all annotated as read-only. It keeps the frozen policy on catalogs with writable tools or missing read-only annotations. [20 refined read traces](refined.zip) · [Refined read scores](refined-report.json) · [Matched comparison data](refined-read-comparison.json)

## Refined write control

The refined policy matched the first shortlist at 2/4 exact write states, 1/4 complete workflows, and zero extra commits. It completed the versioned close and comment in 13,671 tokens, compared with 15,657 for the first shortlist. The create case again made the correct record and omitted the read-back. Both interrupted batch resumes reached the time limit without making the remaining writes. This is why the CLI promotion covers read-only catalogs. [Four refined write traces](refined-writes.zip) · [Write scores](refined-writes-report.json)

## Reproduction

Each archive contains its frozen plan and all traces. Model usage comes from Ollama. Total tokens include cached input. Reports provide cached input and uncached input plus generated output separately. The latter estimates work left after prefix reuse and excludes some costs of servicing cached requests. Warm comparisons can reuse a prompt prefix across neighboring arms. The cache-reset protocol unloads each trial's checkpoint before warming it back up, then permits prefix reuse within that trial. Trials ran serially. Repository checks ran briefly during the study, so elapsed times are descriptive.

```sh
unzip recordings/m5-router-optimization/breadth.zip -d results/published-router-breadth
node src/lab/openclaw-report.ts results/published-router-breadth
```

The plan records the MacBook commit and routing source digest. The GitHub mirrors store matching source trees. [Initial shortlist and replay source](https://github.com/rohanadepu/CodeModeLab/tree/6aa026277d951763e0879e288f965d399a15b79c) · [Expanded scenario source](https://github.com/rohanadepu/CodeModeLab/tree/834c8abbd0afc260e218ab11ddbd443c59af0ed0) · [Refinement and cache-reset source](https://github.com/rohanadepu/CodeModeLab/tree/3b2a1b6cd8257e231f23d1423976def99221cfa5) · [Refined write source](https://github.com/rohanadepu/CodeModeLab/tree/f137854f06aadd0f48982fd81e0de45403aa9ae1) · [Archive checksums](SHA256SUMS)
