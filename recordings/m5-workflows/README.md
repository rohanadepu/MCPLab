# Long handoffs and MCP write workflows

This study uses realistic handoff text and fictional records on an Apple M5 MacBook. Its reads cover warehouse dispatch, finance, release readiness, and product analytics. Each read condition has a 20–49-word brief and a 975–1,068-word handoff packet. Both supply the same current request and use the same task, fixture seed, catalog, and answer checks. First requests on the long read packets used 1,624–1,808 input tokens, including host instructions and visible tool schemas. [Protocol and run commands](../../docs/workflow-validation.md)

## Reads

The three modes each completed two of four brief requests and two of four long handoffs. The cache was cleared before each attempt. The model was Qwen3.5 4B Q4_K_M with 32,768 tokens of context.

| Workflow | Brief, modes completed | Packet, modes completed | Refined Adaptive packet | Fixed Search packet |
| --- | ---: | ---: | ---: | ---: |
| Check east warehouse availability against a customer order | 0/3 | 0/3 | Request cap | Request cap |
| Reconcile order value against issued refunds | 3/3 | 3/3 | 8,333 tokens | 8,293 tokens |
| Verify a deployment and check for open critical blockers | 0/3 | 0/3 | Incorrect evidence | Incorrect evidence |
| Count dismissals across detailed session event logs | 3/3 | 3/3 | 12,013 tokens | 20,821 tokens |

Adaptive used 42.3% fewer total tokens on the long analytics task than Fixed Search. After subtracting cached input, the counts were 5,484 and 17,604. The sandbox kept the detailed event records out of the model's intermediate prompts and returned the requested counts. The refund outputs cost about the same on the long packet. The refined router did save 1,808 tokens against Fixed Search on the brief refund task.

The warehouse handoff shifted both adaptive modes from Search to Code Mode. Background references to events and counts matched the routing heuristic. Search also struggled independently. In the brief across all three modes, it surfaced warehouse forecasts and snapshots ahead of the live inventory tool. The model used the snapshot and missed the evidence required for the order. In the full handoff, the models ran out of requests.

For the brief release task all three modes made the correct hold recommendation with incorrect evidence. The underlying deployment succeeded, and an open critical issue required the hold. The model instead used a deployment request status and an issue archive and reported a failed deployment with no blocker. The workflow score rejected the result. Both prompt styles failed across all three modes. [Read scores](reads-report.json) · [All 24 read traces](reads.zip)

## Replay the read panel

```sh
unzip recordings/m5-workflows/reads.zip -d results/published-workflow-reads
node src/lab/openclaw-report.ts results/published-workflow-reads
```

The archive contains the plan, all traces, and the prompt fingerprints. The public source tree matches the MacBook commit in the plan. [Read benchmark source](https://github.com/rohanadepu/CodeModeLab/tree/f65fc5191f4f465a9d153792dac8f46aa2a6c2a9) · [Archive checksums](SHA256SUMS)
