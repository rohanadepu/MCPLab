# MCP write stress results

The study ran 30 model trials and 96 direct MCP probes on the M5 MacBook. The model trials used Qwen3.5 9B Q4_K_M with 32,768 tokens of context, 768 output tokens, eight model requests, and 90 seconds. Every model attempt got an independent fixture store. The scorer compared the full stored records, revisions, comments, receipt payloads, and mutation ledger, then checked the required tool sequence and final answer. A complete result permits a single correct JSON block within prose. [Protocol and reproduction](../../docs/write-stress.md)

| Mode across both model panels | Exact persisted state | State and workflow sequence | Complete workflow | Extra commits |
| --- | ---: | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 7/10 | 6/10 | 6/10 | 0 |
| Experimental MCP Dispatch | 9/10 | 7/10 | 7/10 | 0 |
| OpenClaw Search | 9/10 | 8/10 | 6/10 | 0 |

OpenClaw Search completed four of the ten trials under the strict answer format. The shared normalization rule also counted both promoted-draft trials. On six joint completions the refinement used a median 715 more total tokens than MCP Dispatch (frozen). The tested write workloads provide no consistent token-saving result between the two CodeModeLab policies.

## Fault panel

| Mode | Exact persisted state | State and workflow sequence | Complete workflow | Extra commits |
| --- | ---: | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 3/4 | 2/4 | 2/4 | 0 |
| Experimental MCP Dispatch | 4/4 | 3/4 | 3/4 | 0 |
| OpenClaw Search | 4/4 | 3/4 | 2/4 | 0 |

- **Stale revision.** MCP Dispatch received a conflict, refreshed the record, and closed it with the updated revision while preserving the competing priority change. It verified the close. MCP Dispatch (frozen) reported a closed status after a read, with zero commits. OpenClaw Search closed the ticket and reached the request cap before verification.
- **Promoted draft.** All three modes accepted the rejection and read back the now-open ticket. OpenClaw Search returned a correct JSON block within prose. The only persisted mutation came from the simulated competing actor.
- **Lost comment response.** All three produced one stored comment, retried the same receipt, and verified the comment. OpenClaw Search made one additional rejected call with invalid arguments before the successful recovery.
- **Conflicting receipt.** The original comment and receipt survived all three runs. Only OpenClaw Search performed the requested rejection check and read back the original. It exhausted its request budget before submitting the receipt. Both CodeModeLab modes read the comments and hit the response ceiling before attempting the conflict.

Rejected write attempts are counted independently of commits. The lost-response replay can complete after correcting a rejected malformed call. The protected-state cases require respecting the allowed mutation boundary as part of the workflow. [Fault scores](faults-report.json) · [All 12 fault traces](faults.zip)

## Larger workflow panel

The second panel varied seeds and catalogs, used four longer handoff packets, and included a restart with 100 available tools. Each mode completed four of six conditions.

- **Stale close with a long handoff.** Both CodeModeLab modes reported the ticket closed after a read, with zero commits. OpenClaw Search refreshed the revision, preserved priority, verified the close, and answered on its eighth request.
- **Promoted draft, lost comment, and approval lookalikes.** All six promoted-draft trials across both panels preserved and verified the active ticket. All six lost-comment trials recorded exactly one comment and verified it. In the approval lookalike case, the exact phrase appeared on a different ticket and the target carried pending wording. All three modes read the target and its comments and attempted zero mutations.
- **Four-mutation batch.** MCP Dispatch committed both closes and both comments, and read back both tickets and their comments. It had used exact ticket reads in place of the requested initial queue listing and timed out before the receipt. OpenClaw Search committed one close before timing out. MCP Dispatch (frozen) timed out with an empty ledger.
- **100-tool restart.** Both CodeModeLab modes finished the remaining two closes, verified the queue, and returned the exact receipt. Each used 24,285 tokens. OpenClaw Search made and verified the same two writes and timed out before the final answer. The three ledgers preserved both pre-restart commits. [Workflow scores](workflows-report.json) · [All 18 workflow traces](workflows.zip)

## Direct MCP protocol probes

| Store access pattern | Checks passed |
| --- | ---: |
| One active server per file, including retries, overlapping requests, and restart | 72/72 |
| Two live servers sharing one file, stale revision checks | 0/12 |
| Two live servers sharing one file, distinct creates | 0/12 |

The shared-file checks deliberately loaded the same starting state into two server processes, then issued the two writes in sequence. In every stale-revision trial, the second server accepted the old revision and reopened the ticket that the first server closed. In every distinct-create trial the two calls returned the same ticket ID and the file retained only the second create and receipt.

The fixture keeps state in each server process and replaces the whole JSON file on commit. A revision check against a process's private snapshot can therefore accept a stale write. The model trials used one server per independent file. The direct probes isolate a storage defect from the end-to-end agent results. [All 96 direct probe results](protocol-report.json)

## Replay

```sh
unzip recordings/m5-write-stress/faults.zip -d results/published-write-stress-faults
node src/lab/openclaw-report.ts results/published-write-stress-faults
unzip recordings/m5-write-stress/workflows.zip -d results/published-write-stress-workflows
node src/lab/openclaw-report.ts results/published-write-stress-workflows
node src/lab/probe-support-writes.ts results/replayed-write-stress-protocol.json
```

The archives include the matched plans and the model, tool, and state traces. The public trees match the MacBook commits used for the panels and probes. [Fault panel source](https://github.com/rohanadepu/CodeModeLab/tree/7165d39c1a80f341d554e4dfe8a28c6c018ed5cd) · [Workflow panel source](https://github.com/rohanadepu/CodeModeLab/tree/b4cd5ad5fcdec3ddbed6afa9a7bd0e5714a7ae81) · [Probe source](https://github.com/rohanadepu/CodeModeLab/tree/e7f1d3542c59e2a8c8b364e220ee0e3f074a97da) · [Checksums](SHA256SUMS)
