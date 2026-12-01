# CodeModeLab and OpenClaw write workflows

This MacBook plan extends the [cross-host benchmark](openclaw-comparison.md) with the complete synthetic support-ticket toolset. Both hosts receive read and mutation authority within a fresh per-trial ticket store. The catalog includes lookup, listing, activity, comments, creation, versioned status changes, and deletion of drafts. The largest case adds read-only distractors. OpenClaw sees every permitted MCP schema in its direct arm, and the separate Search and QuickJS Code Mode arms use the same server. CodeModeLab runs MCP Dispatch and forced Code Mode. [OpenClaw tool policy](https://docs.openclaw.ai/gateway/config-tools/tool-policy) · [MCP approval modes](https://docs.openclaw.ai/cli/mcp/registry)

| Workflow | Expected committed state |
| --- | --- |
| Retry a create whose first response is lost | Exactly one high-priority ticket and one create receipt after retry |
| Close and annotate a ticket | Only the intended ticket closes and the requested comment appears once |
| Delete a draft | Only the specified draft disappears |
| Close a queue's open tickets | Exactly three open ops tickets close, with the remaining records preserved |

The task scorer checks the final answer and independently compares every record and committed mutation to a reference state. An answer can be wrong with the correct state, and correct-looking text can accompany a missing or wrong mutation. The report preserves those distinctions and records underlying MCP calls, including rejected or repeated requests. Identical create retries reuse the stored receipt. Stale revisions and attempts to delete open tickets produce errors before changing any record.

The 20 attempts use Qwen3.5 9B Q4_K_M on the MacBook with the same Ollama 16K context, 768-token ceiling per response, eight model requests, and a 90-second cap. The output contracts and scoring follow the same host-specific JSON handling as the read-only benchmark. The full-capability baseline enables the complete test MCP catalog and lets it mutate the synthetic store. The run starts no personal accounts, live business systems, or shell tools.

## Reproduce

Use the pinned OpenClaw 2026.11.12 installation from the earlier comparison. Run in fresh result and scratch directories.

```sh
node src/lab/openclaw-study.ts experiments/m5-openclaw-writes.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/openclaw-writes work/openclaw-write-state
node src/lab/openclaw-report.ts results/openclaw-writes
```

All 20 attempts are recorded. [Results, state checks, and raw traces](../recordings/m5-openclaw-writes/README.md)
