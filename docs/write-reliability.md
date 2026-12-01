# Verified support writes

The local support MCP server keeps the existing JSON store and serializes writers with an adjacent SQLite lock file. A writer acquires the lock before loading the current snapshot, checking revisions and request receipts, and replacing the JSON file. The replacement uses a uniquely named temporary file in the same directory. Reads load the latest committed file. A create receipt keeps the record returned by the original create, even if the current ticket later changes.

In CodeModeLab's support workflows, a completed reply requires the expected persisted state, the scenario's required tool sequence, and an exact answer. A required follow-up read must start after its prerequisite completes and cover the requested records. For example, listing quality drafts cannot verify the deletion of an operations draft. Read-only approval outcomes also require the relevant evidence.

The CLI includes `writeVerification` in its JSON summary. An unverified model submission is kept in the trace as a candidate and the CLI exits with a failure status. The audit includes the observed ledger changes after the start of the attempt, which may include changes from other actors in the test. A resumed run excludes its setup commits from that list.

| Verification status | Meaning |
| --- | --- |
| `verified` | Persisted state and required tool sequence agree with the requested outcome. The submitted answer is checked separately. |
| `state_mismatch` | Persisted state differs from the expected outcome. This includes partial workflows and extra mutations. |
| `verification_missing` | The persisted state matches, and some required tool evidence is missing, out of scope, or overlapping its prerequisite. |
| `state_unavailable` | The host could not audit the store. |

The audit reads the store and its captured tool calls. The benchmark continues to score OpenClaw from its captured trace, and the live gate applies to CodeModeLab's support scenarios. The storage implementation and probes use local files on the MacBook.

## Reproduce

```sh
pnpm check
pnpm test
node src/lab/probe-support-writes.ts results/write-reliability-protocol.json
LAB_SEED=62 pnpm lab mcp-dispatch support-comment-retry qwen3.5:9b-q4_K_M results/write-reliability-cli.json
```

The model retest uses the original two matched stress plans. The direct suite repeats the original 96 probes and adds 36 simultaneous write checks across two live MCP servers. The unit suite also kills a child process while it holds the write lock and checks that the prior snapshot survives and a new writer can acquire the lock. [Original stress protocol](write-stress.md)
