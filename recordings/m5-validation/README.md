# MacBook MCP validation

The write-recovery panel used an Apple M5 MacBook with 24 GB of memory, Qwen3.5 9B Q4_K_M, and OpenClaw 2026.11.12. Each mode saw the same synthetic MCP task, 25-tool catalog, and three fixture seeds. The CodeModeLab routing policy was frozen before these runs. [Protocol and replay commands](../../docs/validation-panels.md)

## Interrupted write recovery

All 15 trials started from two committed ticket updates. The second commit's response was lost. The resumed session had no conversation history and had to inspect the saved state, close the remaining two tickets, and verify the result.

| Mode | Exact persisted state | Verified write sequence and exact answer | Extra commits |
| --- | ---: | ---: | ---: |
| CodeModeLab MCP Dispatch | 1/3 | 0/3 | 0 |
| CodeModeLab Search | 1/3 | 0/3 | 0 |
| CodeModeLab Code Mode | 0/3 | 0/3 | 0 |
| OpenClaw Direct | 2/3 | 2/3 | 1 |
| OpenClaw Search | 3/3 | 2/3 | 0 |

OpenClaw Search inspected, updated, and verified the state in all three trials. In seed 62 it returned parseable JSON with an extra field and incorrectly separated tickets closed before and after the restart. The shared scorer rejected that answer. OpenClaw Direct made a duplicate update to an already-closed ticket in the same seed. The extra revision and ledger entry caused the state check to fail despite all four tickets ending closed.

MCP Dispatch and fixed Search surfaced the update tool in seed 105 and closed the correct tickets. Both exhausted the eight-request budget before checking the resulting state or returning a final answer. They failed to surface the update tool in the other two seeds. Fixed Code Mode timed out on all three seeds.

On the two seeds where both OpenClaw modes completed, Search used 1,826 fewer total model tokens than Direct at the median. MCP Dispatch had no jointly completed recovery trials with any comparator, so a paired recovery cost comparison against MCP Dispatch has zero observations. [Scored recovery report](resume-report.json) · [Frozen plan and all 15 traces](resume.zip)

## Held-out reads

The read panel used Qwen3.5 4B Q4_K_M on the same MacBook. Each mode attempted the three new workflows with three fixture seeds. A completion requires an exact final answer and successful calls to the required MCP operation. Permitting a single fenced JSON block inside prose left the completion totals unchanged.

| Mode | Release lookup, 10 tools | Live rollout, 100 tools | Log rollup, 25 tools | Total |
| --- | ---: | ---: | ---: | ---: |
| CodeModeLab MCP Dispatch | 3/3 | 3/3 | 3/3 | 9/9 |
| CodeModeLab Search | 3/3 | 3/3 | 0/3 | 6/9 |
| CodeModeLab Code Mode | 0/3 | 3/3 | 3/3 | 6/9 |
| OpenClaw Direct | 3/3 | 0/3 | 0/3 | 3/9 |
| OpenClaw Search | 3/3 | 3/3 | 0/3 | 6/9 |

MCP Dispatch used Direct for the release lookup, Search for the live rollout, and Code Mode for the log rollup on all three seeds. Fixed Search used 2,157 model tokens for each release lookup against MCP Dispatch's 4,846. The route that completed the most workflows still left token savings on the simplest one.

On the six paired successes with OpenClaw Search, MCP Dispatch used 10,979 fewer total model tokens at the median. The median paired reduction was 68% overall and 77% across the three 100-tool lookups. OpenClaw Direct rejected the 100-tool prompts during its context precheck, before any inference request.

Fixed Search exceeded context after adding the raw log results to the prompt. Code Mode counted events in the sandbox and fed compact results back to the model. Fixed Code Mode exhausted the request cap on each release lookup. OpenClaw Search exhausted the same cap on every log rollup, and OpenClaw Direct hit the wall-clock limit on each of those attempts. [Scored read report](heldout-report.json) · [Frozen plan and all 45 traces](heldout.zip)

## Full-catalog recovery control

After the first recovery panel, we tested CodeModeLab's fixed Direct mode with the same 9B checkpoint, three seeds, and limits. Each first model request contained all 25 MCP tools, including `update_ticket`, and the answer submission control.

Direct made exactly the two remaining writes and verified the resulting state in all three seeds. It returned the exact final answer once. The other two trials reached the 90-second cap after the verification read, during the next model request. The one complete Direct trial used 44,708 tokens, compared with 27,067 for OpenClaw Search on that seed.

The control shows that the same model and MCP tools could finish the state changes once the write tool was available from the start. Loading the full catalog still left two runs without a final answer under the time limit. This diagnostic reused the recovery task after the initial comparison. [Scored control report](direct-report.json) · [Frozen plan and all three traces](direct.zip)

## Replay

The archives contain the plans, traces, reported model usage, and calls to the synthetic MCP servers. Local workspace paths are replaced with a placeholder. The plans record the MacBook's local commit IDs. GitHub has matching source trees for the three runs. [Recovery source](https://github.com/rohanadepu/CodeModeLab/tree/0df2d8350906c9d9c38cb5af6e749e174ba3d99c) · [Held-out source](https://github.com/rohanadepu/CodeModeLab/tree/33f4c67cd85293186e307ee027638d6e1eac6246) · [Control source](https://github.com/rohanadepu/CodeModeLab/tree/4773d30c5c1a2e1c6680266105be8203e8be08a0) · [Archive checksums](SHA256SUMS)

```sh
unzip recordings/m5-validation/resume.zip -d results/published-validation-resume
node src/lab/openclaw-report.ts results/published-validation-resume
unzip recordings/m5-validation/heldout.zip -d results/published-validation-heldout
node src/lab/openclaw-report.ts results/published-validation-heldout
unzip recordings/m5-validation/direct.zip -d results/published-validation-direct
node src/lab/openclaw-report.ts results/published-validation-direct
```

The panels cover one synthetic write workflow and three synthetic read workflows on different checkpoints. The seeded repeats exercise fixture variation within each workflow. Repository checks ran briefly during the held-out panel, so treat wall-clock comparisons as descriptive.
