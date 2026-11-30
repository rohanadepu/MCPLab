# Repeated evidence experiment

The 4B recurring-incidents retest executed the same JavaScript seven times and returned identical successful results each time. The issue-triage retest executed one source six times and exhausted its 24 underlying calls. The failure-only retry check had no reason to interrupt those successful executions.

The experimental progress check applies to both Search and Code Mode. It compares the result with the earlier result from the same read operation, arguments, and script capability set. A repeated response points the model back to its existing evidence. Two consecutive rounds containing only repeated results end in a distinct recorded stall. The replay retains each real execution and continues to count all underlying calls. Scripts that encounter nested tool failures can retry.

The check is opt-in through `progressGuard` in a pilot configuration. The matched-controls rerun leaves it off. The follow-up retests recurring incidents with the check off and on at the same checkpoint, fixture seed, catalog, and budget. The paired report includes separate timing and token comparisons for cases where both strategies earned an exact match.

```sh
pnpm lab pilot experiments/m5-progress-guard-control.json results/m5-progress-guard-control
pnpm lab pilot experiments/m5-progress-guard.json results/m5-progress-guard
```
