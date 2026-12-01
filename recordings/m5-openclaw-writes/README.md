# Full MCP catalog and write comparison

The 20 attempts ran on the 24 GB M5 MacBook Air with Qwen3.5 9B Q4_K_M and Ollama 0.40.19. Every arm received the same complete support MCP catalog, including write authority over a fresh synthetic ticket store. The batch case included 15 extra read-only tools. OpenClaw 2026.11.12 ran Direct, Search, and QuickJS Code Mode. CodeModeLab ran the MCP Dispatch route and fixed Code Mode. [Method and reproduction](../../docs/openclaw-writes.md)

| Mode | Correct committed state | Correct state and final answer | Correct state and prescribed workflow |
| --- | ---: | ---: | ---: |
| CodeModeLab MCP Dispatch | 3/4 | 3/4 | 3/4 |
| CodeModeLab Code Mode | 4/4 | 4/4 | 2/4 |
| OpenClaw Direct | 4/4 | 4/4 | 3/4 |
| OpenClaw Search | 4/4 | 4/4 | 2/4 |
| OpenClaw Code Mode | 1/4 | 0/4 | 1/4 |

The workflow column checks ordered reads and writes, including the create retry after a simulated lost response and the required read-back. It scores the tool sequence independently of the final answer. The state check compares all ticket records, comments, receipt keys, and committed changes. All 27 committed changes matched the requested operation and target. Some trials omitted requested calls.

## Accuracy and token cost

| Case | CodeModeLab MCP Dispatch | CodeModeLab Code Mode | OpenClaw Direct | OpenClaw Search | OpenClaw Code Mode |
| --- | ---: | ---: | ---: | ---: | ---: |
| Create with lost response | 8,277 | 3,430 | 11,724 | 21,168 | — |
| Close and comment | 20,235 | 6,878 | 19,855 | 34,313 | — |
| Delete one draft | 8,069 | 6,157 | 15,485 | 22,041 | — |
| Batch close the ops queue | — | 12,157 | 28,618 | 42,866 | — |

Tokens are shown for attempts with both correct state and correct final answers. The per-trial report includes partial and failed attempts. Fixed CodeModeLab Code Mode used fewer tokens than both successful OpenClaw arms on all four cases. It omitted the read-back on create. For deletion it listed drafts to obtain the revision, then listed them again after deleting the target. On the batch, fixed CodeModeLab Code Mode and OpenClaw Direct each performed five calls and verified the result. The former used 12,157 tokens and took 47.15 seconds. OpenClaw Direct used 28,618 tokens and took 41.77 seconds including CLI startup and cleanup.

The MCP Dispatch router selected Search on the batch. It found the update tool on a later discovery turn, reached the 90-second cap, and made zero writes. OpenClaw Search and Direct and fixed CodeModeLab Code Mode all closed exactly the three intended tickets. OpenClaw Code Mode successfully closed and annotated the single ticket in the second case, verified it, then ran out of requests before submitting its final answer. The ledger records both committed writes.

Each condition was tested once. The compared hosts use their own prompting, tool interfaces, and final-answer flow. These observations apply to the authorized synthetic MCP catalog and this checkpoint.

## Recordings

The archive includes frozen plans, all 20 traces, OpenClaw MCP call logs, and observed committed state. Workspace paths in the archive are replaced with a placeholder. [Trace archive](traces.zip) · [Analysis](report.json) · [Checksum](SHA256SUMS)

```sh
unzip recordings/m5-openclaw-writes/traces.zip -d results/published-openclaw-writes
node src/lab/openclaw-report.ts results/published-openclaw-writes
```
