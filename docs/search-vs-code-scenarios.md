# Search-based MCP versus Code Mode

The suite contains 45 seeded scenarios across nine families. Both strategies use the same model, fixture, catalog order, discovery policy, and execution budget within a pair. Each produces a structured answer scored against an independent fixture query.

| Family | Example workloads |
| --- | --- |
| Lookup | Issue severity, deployment ownership, empty incident windows |
| Ambiguous discovery | Live rollout versus approval tools, published releases versus candidates, service incidents versus maintenance |
| Dependencies | Known release IDs, named repository to commits, deployment to repository to release |
| Fan-out | Two, four, or eight independent deployment reads, plus service and repository comparisons |
| Pagination | Matched wide and narrow responses, issue audits, multi-service deployment pages |
| Conditional calls | Incident follow-up only after failures, release lookup only for open critical issues, empty-result branches |
| Payload pressure | Diagnostic signature histograms and identical event rollups with compact or verbose messages |
| Recovery | Matched clean and fail-once calls, partial retry across services, retry followed by pagination |
| Joins and aggregation | Failure-rate arithmetic, issue/deployment intersections, time-window correlation, commit-set differences |

## Matched controls

The quick plan runs eight scenarios and yields 16 trials on the 4B checkpoint.

- **Dependencies.** One release-and-commits task needs the first result to identify its second lookup. Its companion supplies the release ID so the two calls can start independently. Both answers and both business operations are the same.
- **Pagination.** Both audit the same records. The server clamps one case to two items per page while the companion can return eight. The schemas and prompt stay the same.
- **Payload.** Both count the same signatures over the same four incident records. Only diagnostic message length changes. The verbose responses remain within the per-tool byte cap.
- **Recovery.** Both count the same incidents. The faulted case returns one temporary error and then serves the same data on retry.

## Running on the MacBook

```sh
pnpm lab scenarios
pnpm lab pilot experiments/m5-head-to-head-quick.json results/search-code-quick
pnpm lab head-to-head results/search-code-quick
pnpm web:recording results/search-code-quick
```

The stress plan runs 80 trials across both checkpoints and two catalog sizes with 150 ms simulated delay. The full sweep runs 360 trials across two checkpoints and two seeds. Run each matrix serially. The full sweep is intended for broader coverage after the quick and stress plans.

The report accepts an active or completed pilot directory. It includes only groups where both strategies have recorded an attempt. It counts exact matches, win/loss pairs, and failure modes, and computes median within-pair differences when both measurements exist. Negative token or elapsed-time differences mean search consumed less. Repeated cases share fixture and scenario families, so the reported differences are descriptive.
