# Frozen-router validation

The prospective panels use the router already checked into CodeModeLab. Its source SHA-256 is recorded in each plan. Fixed Search, fixed Code Mode, OpenClaw Direct, and OpenClaw Search are the comparators. The OpenClaw version, checkpoint digest, task seeds, and arm order are frozen in the recordings.

| Panel | Workflows | Seeds | Modes | Attempts | Local model |
| --- | ---: | ---: | ---: | ---: | --- |
| Resume a partially committed batch | 1 | 3 | 5 | 15 | Qwen3.5 9B |
| Held-out read workflows | 3 | 3 | 5 | 45 | Qwen3.5 4B |

The holdout covers a 10-tool release lookup, a live rollout lookup among 100 capabilities, and a 25-tool verbose log aggregation. These prompts were added after the router rules were fixed. They are synthetic tasks selected to exercise three workload shapes. Each task uses fixture seeds 19, 62, and 105, with rotating arm order. The two panel sizes test different workloads and checkpoints, so report the panels separately.

The recovery setup starts a real support MCP subprocess, applies the first two of four versioned ticket updates, and loses the response from the second committed update. The subprocess closes. A fresh host and MCP session resume from that store with the original IDs and no prior conversation. Seeds vary which targets were already closed. Setup calls and costs appear separately from the measured resume. Auditing distinguishes the two original commits, commits made during recovery, and extra commits. The final JSON must distinguish already-closed targets from targets closed by the resumed session.

The follow-up diagnostic runs three additional recovery attempts using CodeModeLab's traditional mode with all 25 schemas visible on the first request. It keeps the prompt, seeds, checkpoint, and limits from the recovery panel. This is a post hoc control motivated by the first panel's traces. The router source stays unchanged.

Both hosts use the same schema and scorer. The report measures strict structured output separately from answer content parsed from either a JSON response or a single embedded JSON block. Grounded read completion also requires the designated successful tool calls. Complete write recovery requires the expected final state and logs showing inspection before the remaining two writes and a read-back afterward. Token and latency comparisons use paired complete workflows. Failures stay in the accuracy denominator.

The launcher reuses the local Ollama relay and pinned OpenClaw installation from the earlier comparison. Each trial keeps a 16K context, 768-token response ceiling, eight-model-request ceiling, and 90-second time limit. Run the plans serially on the MacBook.

```sh
node src/lab/openclaw-study.ts experiments/m5-validation-resume.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/validation-resume work/validation-resume
node src/lab/openclaw-study.ts experiments/m5-validation-heldout.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/validation-heldout work/validation-heldout
node src/lab/openclaw-study.ts experiments/m5-validation-direct-recovery.json \
  work/openclaw-runtime/node_modules/.bin/openclaw results/validation-direct work/validation-direct
node src/lab/openclaw-report.ts results/validation-resume
node src/lab/openclaw-report.ts results/validation-heldout
node src/lab/openclaw-report.ts results/validation-direct
```
