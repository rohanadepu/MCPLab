# Answer-format and timeout diagnosis

The original pilot reported prose answers as invalid even when they contained the exact requested facts. In warm trial 0068 the 2B search arm reported deployment dep-1-3 as failed in prose. Trial 0070 returned the correct release version and all three commit IDs in prose. Other prose answers contained wrong facts, including a release-candidate version retrieved from a distractor.

The four wall-time failures in the first 71 recorded trials spent 88.8–89.3 seconds in model requests. Sandbox spans occupied less than 0.6 seconds in each case. The most common sandbox error in that snapshot was a missing result. Generated code often ended with a bare await, a call to an async main function, or a call that logged its result. The former wrapper expected an explicit return and often discarded those values. Repeating failed scripts then spent more inference time. The 4B recurring-timeout scenario also hit the 768-token output cap before the provider returned a tool call, which appeared as an empty answer.

## Changes

- Accept a complete JSON answer that passes the task schema. A nonempty prose answer can use one additional schema-constrained formatting request within the existing eight-call budget. The formatting request receives the task, schema, and candidate answer. It keeps the original candidate in the trace and has no tools. [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs)
- Treat a JavaScript program's last expression as its return value. Run the resulting source only in the Wasm guest. Capture bounded guest-local console output as a fallback when the program returns no value. Traces identify when either path was used.
- Keep strict tool schemas. A failed captured pagination program passed null for an optional string. Validation feedback now names the bad field and reminds models to omit unset optional fields.
- Short-circuit identical deterministic script failures. The model gets a revision prompt, and a round containing only exhausted repeats ends with a distinct status. A temporary MCP failure still allows retry.
- Record model output limits, stalled retries, formatting calls, and the stage of an episode timeout separately. The 90-second episode limit, eight model calls, and 24 underlying tool calls remain in place.

## Targeted reruns

```sh
pnpm lab pilot experiments/m5-format-retest.json results/m5-format-retest
pnpm lab pilot experiments/m5-timeout-retest.json results/m5-timeout-retest
```

The reruns select prior failures. Compare each case with the original trace at the same checkpoint, seed, catalog size, and budget. The results diagnose those cases. A fresh broad comparison is needed to estimate the effect across the whole suite.

## MacBook retest results

The original baseline finished with 126 trials. The targeted reruns matched ten warm attempts on checkpoint, seed, catalog size and ordering, expected answer, and execution limits.

- **2B deployment lookup and release-to-commits, four trials.** All four moved from failed to exact. Both search cases previously returned prose. Both Code Mode cases previously exhausted the turn budget. Each rerun used one schema-constrained formatting request.
- **4B pagination, issue triage, and incident analysis, six trials.** The two original wall timeouts completed in about 79 and 60 seconds on the rerun. Pagination ended with repeated failed scripts, and issue triage exhausted the model-turn budget. The only exact answer was search-based pagination in both rounds. The incident-analysis Code Mode rerun stayed within the output cap and still exhausted its model turns.

The pagination retest showed a script catching and hiding an MCP null-argument validation error. A subsequent regression fix preserves that diagnostic when a script returns no value. A scripted test verified the error feedback and an exact corrected pagination result against the real MCP server. The live comparison above predates that final feedback change.
