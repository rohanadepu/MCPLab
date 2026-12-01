# Long handoffs and MCP write workflows

This study ran 50 attempts with realistic handoff text and fictional records on an Apple M5 MacBook. Its reads cover warehouse dispatch, finance, release readiness, and product analytics. Each read condition has a 20–49-word brief and a 975–1,068-word handoff packet. Both supply the same current request and use the same task, fixture seed, catalog, and answer checks. First requests on the long read packets used 1,624–1,808 input tokens, including host instructions and visible tool schemas. [Protocol and run commands](../../docs/workflow-validation.md)

## Reads

The three modes each completed two of four brief requests and two of four long handoffs. The cache was cleared before each attempt. The model was Qwen3.5 4B Q4_K_M with 32,768 tokens of context.

| Workflow | Brief, modes completed | Packet, modes completed | MCP Dispatch packet | Fixed Search packet |
| --- | ---: | ---: | ---: | ---: |
| Check east warehouse availability against a customer order | 0/3 | 0/3 | Request cap | Request cap |
| Reconcile order value against issued refunds | 3/3 | 3/3 | 8,333 tokens | 8,293 tokens |
| Verify a deployment and check for open critical blockers | 0/3 | 0/3 | Incorrect evidence | Incorrect evidence |
| Count dismissals across detailed session event logs | 3/3 | 3/3 | 12,013 tokens | 20,821 tokens |

MCP Dispatch used 42.3% fewer total tokens on the long analytics task than Fixed Search. After subtracting cached input, the counts were 5,484 and 17,604. The sandbox kept the detailed event records out of the model's intermediate prompts and returned the requested counts. The refund outputs cost about the same on the long packet. The refined router did save 1,808 tokens against Fixed Search on the brief refund task.

The warehouse handoff shifted both MCP Dispatch versions from Search to Code Mode. Background references to events and counts matched the routing heuristic. Search also struggled independently. In the brief across all three modes, it surfaced warehouse forecasts and snapshots ahead of the live inventory tool. The model used the snapshot and missed the evidence required for the order. In the full handoff, the models ran out of requests.

For the brief release task all three modes made the correct hold recommendation with incorrect evidence. The underlying deployment succeeded, and an open critical issue required the hold. The model instead used a deployment request status and an issue archive and reported a failed deployment with no blocker. The workflow score rejected the result. Both prompt styles failed across all three modes. [Read scores](reads-report.json) · [All 24 read traces](reads.zip)

## Writes

The support panel used Qwen3.5 9B Q4_K_M with a 32,768-token context. Five conditions use 948–972-word handoff packets. The sixth is the matched 40-word create retry. Every attempt uses its own ticket store. The scorer checks committed changes, required verification, and the final answer separately.

| Mode | Exact persisted outcome | State and tool sequence correct | Complete workflow | Extra commits |
| --- | ---: | ---: | ---: | ---: |
| MCP Dispatch (frozen) | 5/6 | 4/6 | 4/6 | 0 |
| Experimental MCP Dispatch | 5/6 | 4/6 | 4/6 | 0 |
| OpenClaw Search | 5/6 | 4/6 | 2/6 | 0 |

The complete-workflow column accepts a single correct JSON block within prose. OpenClaw Search completed one workflow under the strict output rule and a second under the shared normalization rule. Its long create receipt contained the right JSON inside prose after a valid retry and verification.

- **Close with owner approval.** MCP Dispatch (frozen) performed the approved update and read it back. The experimental refinement returned the exact expected receipt with an empty write ledger. Its first shortlist exposed add-comment and delete-draft schemas, both out of scope for the current request. OpenClaw Search made and verified the authorized update, then exhausted its request budget before answering.
- **Approval absent.** All three modes preserved the store and attempted zero mutations. MCP Dispatch and OpenClaw Search also read both the ticket and comments. MCP Dispatch (frozen) read the comments and returned the correct decision, falling short of the evidence requirement.
- **Create after a lost tool response.** All modes created exactly one record with each prompt. MCP Dispatch (frozen) verified it in both versions. MCP Dispatch and OpenClaw Search skipped the independent read-back on the brief and performed it on the packet.
- **Close and add a comment.** Both CodeModeLab modes committed the correct status and comment, then read the ticket again. OpenClaw Search committed the close and reached the request cap before appending the comment.
- **Resume an interrupted batch.** MCP Dispatch made exactly the two remaining updates, verified the resulting state, and returned the correct receipt in 20,869 tokens. MCP Dispatch (frozen) committed one of the remaining writes before timing out. OpenClaw Search committed and verified both remaining writes, then reached the time limit.

The MCP Dispatch versions tied on complete workflows and had two shared completions. The experimental refinement spent 1,869 more tokens on the long create retry and 9,111 more on close-and-comment. Its two additional successes came from the missing-approval and resume cases. MCP Dispatch (frozen) alone completed the approved close and the brief create retry. [Write scores](writes-report.json) · [All 18 write traces](writes.zip)

## Route from the current request

After inspecting the initial read failures, we reran the four long packets using only the explicit current request for the routing decision. The model received the full original handoff, with matching prompt fingerprints across both panels. Fixed Direct received those same packets with the full catalog available.

| Long workflow | MCP Dispatch, full-packet routing | MCP Dispatch, request-only routing | Fixed Direct |
| --- | ---: | ---: | ---: |
| Warehouse availability | Request cap | 16,225 tokens | 27,597 tokens |
| Refund reconciliation | 8,333 tokens | 5,318 tokens | 15,801 tokens |
| Release readiness | Incorrect evidence | Incorrect evidence | Context overflow |
| Analytics dismissals | 12,013 tokens | 12,013 tokens | 30,423 tokens |

The request-only route completed three of four handoffs. It exposed the order-line tool first for warehouse dispatch. After reading the lines, the model issued a more specific inventory search that surfaced the live stock tool. It then checked both SKUs and returned the correct result. Fixed Direct also completed the warehouse task. In refund reconciliation, request-only routing kept the result exact and cut token usage by 36.2% against full-packet routing. The 100-tool release remained unresolved. The model still selected tools for the wrong records, and Fixed Direct exceeded its 32,768-token context.

The routing control is a post hoc diagnostic on four authored packets with a clearly marked request section. The write panel uses four scripted support workflows. These results describe the tested configurations and local stores. [Routing control scores](routing-control-report.json) · [All eight control traces](routing-control.zip)

## Replay

```sh
unzip recordings/m5-workflows/reads.zip -d results/published-workflow-reads
node src/lab/openclaw-report.ts results/published-workflow-reads
unzip recordings/m5-workflows/writes.zip -d results/published-workflow-writes
node src/lab/openclaw-report.ts results/published-workflow-writes
unzip recordings/m5-workflows/routing-control.zip -d results/published-workflow-routing-control
node src/lab/openclaw-report.ts results/published-workflow-routing-control
```

Each archive contains the plan, all traces, and the prompt fingerprints. The public source trees match the MacBook commits in the plans. [Read benchmark source](https://github.com/rohanadepu/CodeModeLab/tree/f65fc5191f4f465a9d153792dac8f46aa2a6c2a9) · [Write benchmark source](https://github.com/rohanadepu/CodeModeLab/tree/8603a9b6414821b76e49a44d2e1c72a7976954ca) · [Routing control source](https://github.com/rohanadepu/CodeModeLab/tree/4896ac9e57561d28b46ef3ed1c4c57d143558c48) · [Archive checksums](SHA256SUMS)
