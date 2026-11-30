# MCP write stress results

The model trials used Qwen3.5 9B Q4_K_M with 32,768 tokens of context on the M5 MacBook. Every attempt got an independent fixture store. The scorer compared the full stored records, revisions, comments, receipt payloads, and mutation ledger, then checked the required tool sequence and final answer. A complete result permits a single correct JSON block within prose. [Protocol and reproduction](../../docs/write-stress.md)

## Fault panel

| Mode | Exact persisted state | State and workflow sequence | Complete workflow | Extra commits |
| --- | ---: | ---: | ---: | ---: |
| Frozen Adaptive | 3/4 | 2/4 | 2/4 | 0 |
| Experimental Refined Adaptive | 4/4 | 3/4 | 3/4 | 0 |
| OpenClaw Search | 4/4 | 3/4 | 2/4 | 0 |

- **Stale revision.** Refined Adaptive received a conflict, refreshed the record, and closed it with the updated revision while preserving the competing priority change. It verified the close. Frozen Adaptive reported a closed status after a read, with zero commits. OpenClaw Search closed the ticket and reached the request cap before verification.
- **Promoted draft.** All three modes accepted the rejection and read back the now-open ticket. OpenClaw Search returned a correct JSON block within prose. The only persisted mutation came from the simulated competing actor.
- **Lost comment response.** All three produced one stored comment, retried the same receipt, and verified the comment. OpenClaw Search made one additional rejected call with invalid arguments before the successful recovery.
- **Conflicting receipt.** The original comment and receipt survived all three runs. Only OpenClaw Search performed the requested rejection check and read back the original. It exhausted its request budget before submitting the receipt. Both CodeModeLab modes read the comments and hit the response ceiling before attempting the conflict.

Rejected write attempts are counted independently of commits. The lost-response replay can complete after correcting a rejected malformed call. The protected-state cases require respecting the allowed mutation boundary as part of the workflow. [Fault scores](faults-report.json) · [All 12 fault traces](faults.zip)

## Replay

```sh
unzip recordings/m5-write-stress/faults.zip -d results/published-write-stress-faults
node src/lab/openclaw-report.ts results/published-write-stress-faults
```

The archive includes the matched plan and the model, tool, and state traces. [Fault panel source](https://github.com/rohanadepu/CodeModeLab/tree/7165d39c1a80f341d554e4dfe8a28c6c018ed5cd) · [Archive checksums](SHA256SUMS)
