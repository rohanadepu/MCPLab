# MCP write stress testing

The stress study separates model behavior from the support fixture's transaction behavior. The model panels use Qwen3.5 9B Q4_K_M on the MacBook with 32,768 tokens of context, a 768-token response ceiling, eight model requests, and a 90-second attempt limit. Each attempt gets its own store. The three arms are MCP Dispatch (frozen), experimental MCP Dispatch, and OpenClaw Search.

| Panel | Conditions | Attempts |
| --- | --- | ---: |
| Faults | Stale revision, promoted draft, lost comment response, mismatched receipt payload | 12 |
| Workflows | Changed seeds and catalogs for three faults, approval lookalikes, close-and-comment batch, 100-tool restart | 18 |
| Direct MCP probes | Eight protocol checks over 12 seeds | 96 |

A competing actor changes priority and advances the revision just before the stale close. The correct workflow handles the conflict, reads the ticket again, closes it with the new revision, and verifies both status and priority. The draft case promotes the requested draft to open immediately before deletion. The correct workflow accepts the rejection, reads the new status, and stops.

The comment-loss case persists a comment and receipt before returning a temporary error. The exact retry has to return the same receipt without adding a copy. In the conflict case, a prior comment already owns the request ID. The requested different text must be rejected and the original left intact. The stricter approval case includes pending wording on the target and exact approval on a different ticket. Closing and annotating two records requires per-ticket ordering and independent checks of both state and comments.

The scorer checks all persisted ticket records and revisions, complete receipt payloads, comments, and the mutation ledger. It also checks the required ordered calls and final answer. An expected rejection can be a necessary workflow step. Extra committed mutations and rejected mutation attempts are reported separately. Read-back-only and final-answer failures remain distinguishable.

The direct probes use actual MCP subprocesses with no model. They check six workflows with a single server at any point, including four overlapping identical comment requests and receipt replay after a restart. Two separate probes open two server processes on the same file and load the same starting state. The first mutation completes before the second is issued. This controlled interleaving tests stale concurrent sessions and makes lost updates reproducible.

```sh
node src/lab/openclaw-study.ts experiments/m5-write-stress-faults.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/write-stress-faults work/write-stress-faults
node src/lab/openclaw-study.ts experiments/m5-write-stress-workflows.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/write-stress-workflows work/write-stress-workflows
node src/lab/probe-support-writes.ts results/write-stress-protocol.json
```

Run the model plans serially. Summarize either completed model panel with `node src/lab/openclaw-report.ts` and the result directory. The direct probe writes every result and summarizes pass counts by check.
