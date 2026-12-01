# Long handoffs and MCP writes

The workflow plans test tasks drawn from warehouse dispatch, finance reconciliation, release readiness, analytics, and support desk handoffs. The packets use fictional records. The tools read and mutate real local MCP fixture stores, with a fresh store for every attempt. The benchmark sends no customer messages or production writes.

The brief request states the authorized task and the expected fields. The packet version preserves that request and adds runbook excerpts, quotes from earlier shifts, and notes about adjacent work. Older notes can mention plausible tools, status estimates, or other records. The live tool results supply the facts used by the scorer. The plan records each rendered request's word count, byte count, and SHA-256 digest. The same request reaches every mode in its group.

| Panel | Matched conditions | Modes | MacBook trials |
| --- | ---: | --- | ---: |
| Reads | Four tasks, each brief and as a packet | MCP Dispatch (frozen), MCP Dispatch, Fixed Search | 24 |
| Writes | Six conditions across four workflow types | MCP Dispatch (frozen), experimental MCP Dispatch, OpenClaw Search | 18 |
| Routing control | Four full read packets | MCP Dispatch using the explicit request for routing, Fixed Direct | 8 |

The read plans use Qwen3.5 4B Q4_K_M with the model cache cleared before each attempt. Writes use Qwen3.5 9B Q4_K_M with warm residency and rotated arm order. Both use a 32,768-token context, eight model requests, a 768-token response limit, and 90 seconds. The read and write panels use different checkpoints and are reported separately.

The read scorer requires an exact answer and the expected MCP evidence. The write scorer compares the full ticket records, revisions, comments, receipt keys, and operation ledger. A complete write workflow also requires the expected sequence and final answer. Conditional close has two variants. One ticket has a matching stored owner approval, and the other has no matching approval. In the latter case, a complete result reads the evidence and refrains from attempting a mutation. The create fixture loses a tool response after commit. The batch recovery starts a new session after two commits and a lost response.

The routing control was designed after inspecting early read traces. Both arms send the same long packet to the model. For the refined arm, only the explicit `Current request` section supplies routing keywords. The Direct arm exposes the full catalog and provides a reference when discovery fails. This control tests a specific cause and leaves the normal routing policy unchanged.

```sh
node src/lab/openclaw-study.ts experiments/m5-workflow-reads.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/workflow-reads work/workflow-reads
node src/lab/openclaw-study.ts experiments/m5-workflow-writes.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/workflow-writes work/workflow-writes
node src/lab/openclaw-study.ts experiments/m5-workflow-routing-control.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/workflow-routing-control work/workflow-routing-control
```

Run the plans serially to avoid contention for the local model. The scorer replays from each result directory with `node src/lab/openclaw-report.ts`.
