# Support write reliability retest

This retest runs all 30 original stress trials with the same cases, seeds, checkpoint, router source, contexts, and limits on the MacBook. The changes serialize file-backed support writers and require CodeModeLab's live completion check to confirm persisted state and the required tool sequence. The verifier checks the order of dependent calls and the scope of verification reads. OpenClaw continues to use its own host and is scored from the recorded evidence. [Implementation and reproduction](../../docs/write-reliability.md) · [Original stress results](../m5-write-stress/README.md)

| Mode across both panels | Complete before | Complete after | Exact persisted state after |
| --- | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 6/10 | 6/10 | 7/10 |
| Experimental MCP Dispatch | 7/10 | 7/10 | 9/10 |
| OpenClaw Search | 6/10 | 6/10 | 9/10 |

The three false close claims repeated. The live gate rejected all three for a state mismatch and one additional batch claim for missing workflow evidence. Every rejected claim stayed in the model trace and was withheld from the submitted answer. The retest recorded zero extra commits. The completed-workflow counts stayed at their previous levels.

## Fault panel

| Mode | Complete before | Complete after | Exact persisted state after |
| --- | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 2/4 | 2/4 | 3/4 |
| Experimental MCP Dispatch | 3/4 | 3/4 | 4/4 |
| OpenClaw Search | 2/4 | 3/4 | 4/4 |

The original false close repeated in MCP Dispatch (frozen). The candidate said ticket-2 was closed and the store still showed it open. CodeModeLab emitted `write_unverified`, recorded `state_mismatch`, and withheld the candidate from the submitted answer. Both CodeModeLab modes retained their previous completed fault workflows. OpenClaw completed the conflicting receipt check on this run after previously hitting the request cap. [Fault scores](faults-report.json) · [12 fault traces](faults.zip)

## Larger workflows

Both CodeModeLab modes again attempted to report a closed ticket after only reading it in the long stale-revision handoff. The host reported `write_unverified` with an empty list of new ledger changes in each case.

Experimental MCP Dispatch committed both ticket closures and both comments in the two-ticket batch. It read back the records and issued a receipt. The host recognized all four ledger changes and flagged `verification_missing` because the model skipped the required initial operations listing. In the 100-tool restart, both CodeModeLab modes completed and verified exactly the remaining two closes. Their live verification excluded the two setup commits from changes since the start of the attempt.

OpenClaw's complete-workflow count stayed at six. It gained the conflicting receipt case and lost the long stale-revision case after skipping the final verification read. Its restart left the correct state and evidence and produced two JSON blocks, which the shared final-answer rule rejected. [Workflow scores](workflows-report.json) · [18 workflow traces](workflows.zip)

## Direct MCP and CLI checks

All 132 direct MCP probes passed. The original 24 shared-file cases now reject stale revisions and preserve both independent creates. The 36 new simultaneous checks cover distinct creates, duplicate comment receipts, and two updates with the same revision across independent servers. Both servers read the same committed snapshot afterward. All 72 original single-server probes passed again.

The repository's 51 tests passed, including the killed-writer test and the missing, overlapping, wrong-queue, and sequential verification reads. The regular `pnpm lab mcp-dispatch` CLI also recovered from a lost comment response, returned one verified comment commit, and exited successfully. [All 132 direct probe results](protocol-report.json)

## Replay

```sh
unzip recordings/m5-write-reliability/faults.zip -d results/published-write-reliability-faults
node src/lab/openclaw-report.ts results/published-write-reliability-faults
unzip recordings/m5-write-reliability/workflows.zip -d results/published-write-reliability-workflows
node src/lab/openclaw-report.ts results/published-write-reliability-workflows
node src/lab/probe-support-writes.ts results/replayed-write-reliability-protocol.json
```

The public GitHub trees match the MacBook source revisions in the archives. [Runtime and fault panel source](https://github.com/rohanadepu/CodeModeLab/tree/661d6aea8cc002161fb3006f054dc5029ab12e42) · [Workflow panel and direct probe source](https://github.com/rohanadepu/CodeModeLab/tree/936505cb49a799b3b7483b1c1457bad069b0eb2f) · [Checksums](SHA256SUMS)
