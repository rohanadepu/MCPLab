# Experiment design

The main question is whether JavaScript orchestration improves accuracy or end-to-end latency on 2B–4B checkpoints when structured calling has the same progressive discovery. Use the M5 MacBook Air as the sole benchmark machine. Compare full-catalog calling against search to measure deferred disclosure, and compare search against Code Mode to measure the value of programmatic orchestration under matched discovery.

The November 2026 study already tests thousands of tools and shows a substantial effect from return-shape hints. Its synthetic tools were effectively instant and its agents had 26B–30B total parameters. CodeModeLab focuses on small dense checkpoints with actual MCP stdio, the same search in both progressive strategies, and controlled tool delay. [Prior work](https://arxiv.org/html/2611.19123v1)

## Before collecting pilot evidence

1. Qualify the exact checkpoint/runtime pair on native single, dependent, and parallel calls. Freeze tool-result handling, answer instructions, and sampling settings before collecting results.
2. Add three further task families for pagination, multi-tool joins, and conditional programmatic reasoning. Inject one deterministic retriable failure and preserve it in the trace.
3. Expand the catalog with nested sets of read-only distractors. Keep task tools and data fixed as the catalog grows. Record context overflow or provider rejection for every attempted episode.
4. Start with the 10- and 100-tool settings, both checkpoints, three strategies, five task families, and two seeds. Counterbalance order and run one inference session at a time. Report warm and cold measurements separately.
5. Keep exact-match failures in the denominator. Publish per-episode traces and model digests, hardware, settings, seeds, mean and median latency, and variability. Treat the first five-family pilot as descriptive.

The development-smoke export runs strategies in a fixed order and keeps the checkpoint loaded. It is for functional verification only. Its timings are sensitive to model warmup and prompt reuse.
