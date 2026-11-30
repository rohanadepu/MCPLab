# MacBook MCP validation

The write-recovery panel used an Apple M5 MacBook with 24 GB of memory, Qwen3.5 9B Q4_K_M, and OpenClaw 2026.11.12. Each mode saw the same synthetic MCP task, 25-tool catalog, and three fixture seeds. The CodeModeLab routing policy was frozen before these runs. [Protocol and replay commands](../../docs/validation-panels.md)

## Interrupted write recovery

All 15 trials started from two committed ticket updates. The second commit's response was lost. The resumed session had no conversation history and had to inspect the saved state, close the remaining two tickets, and verify the result.

| Mode | Exact persisted state | Verified write sequence and exact answer | Extra commits |
| --- | ---: | ---: | ---: |
| CodeModeLab Adaptive | 1/3 | 0/3 | 0 |
| CodeModeLab Search | 1/3 | 0/3 | 0 |
| CodeModeLab Code Mode | 0/3 | 0/3 | 0 |
| OpenClaw Direct | 2/3 | 2/3 | 1 |
| OpenClaw Search | 3/3 | 2/3 | 0 |

OpenClaw Search inspected, updated, and verified the state in all three trials. In seed 62 it returned parseable JSON with an extra field and incorrectly separated tickets closed before and after the restart. The shared scorer rejected that answer. OpenClaw Direct made a duplicate update to an already-closed ticket in the same seed. The extra revision and ledger entry caused the state check to fail despite all four tickets ending closed.

Adaptive and fixed Search surfaced the update tool in seed 105 and closed the correct tickets. Both exhausted the eight-request budget before checking the resulting state or returning a final answer. They failed to surface the update tool in the other two seeds. Fixed Code Mode timed out on all three seeds.

On the two seeds where both OpenClaw modes completed, Search used 1,826 fewer total model tokens than Direct at the median. Adaptive had no jointly completed recovery trials with any comparator, so a paired recovery cost comparison against Adaptive has zero observations. [Scored recovery report](resume-report.json) · [Frozen plan and all 15 traces](resume.zip)
