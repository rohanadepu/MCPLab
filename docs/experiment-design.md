# Experiment design

The main question is whether JavaScript orchestration improves accuracy or end-to-end latency on 2B–4B checkpoints when structured calling has the same progressive discovery. Use the M5 MacBook Air as the sole benchmark machine. Compare full-catalog calling against search to measure deferred disclosure, and compare search against Code Mode to measure the value of programmatic orchestration under matched discovery.

The November 2026 study already tests thousands of tools and shows a substantial effect from return-shape hints. Its synthetic tools were effectively instant and its agents had 26B–30B total parameters. CodeModeLab focuses on small dense checkpoints with actual MCP stdio, the same search in both progressive strategies, and controlled tool delay. [Prior work](https://arxiv.org/html/2611.19123v1)

## Pilot protocol

- Keep the 10- and 100-tool settings, two Qwen3.5 checkpoints, three strategies, five task families, and two dataset seeds. Run one inference request at a time on the MacBook. The 120 warm trials are the main pilot. Run six cold deployment lookups in a separate stratum.
- Rotate through the six strategy orders across matched groups. Use the same catalog ordering seed, retrieval policy, fixture, and budgets within each group. Catalog order is computed from the seed and the tool name, so shared tools keep their relative order as the catalog grows.
- Preserve the first temporary error from the incident tool. Identify recovery as a later success with the same arguments, and record task exact match independently.
- Treat parameter and return metadata as a controlled setting. The pilot includes both. Use the input-only setting for a later return-information ablation. The runner can also add identical simulated latency to both MCP servers.
- Keep all attempted trials in the denominator. The summary reports mean, median, minimum, and maximum for elapsed time, reported tokens, model calls, and underlying calls by model, catalog, strategy, and residency. Treat the pilot as descriptive because the five task families are reused across seeds.

The runner checks that Ollama actually loaded the requested context for warm trials. It unloads the checkpoint before each cold trial. Model request time includes the runtime-reported loading component when a load occurs. Sandbox and tool span totals may overlap with each other or with concurrent spans of the same type.

Runtime counts are reported as supplied. Missing usage fields stay null. Schema and intermediate payload bytes include repeated context exposure across turns. Dividing those serialized UTF-8 bytes by four and rounding up gives a rough estimate, kept outside the measured token counts. The Ollama adapter requests that the backend reject oversized input rather than truncate it. Provider errors and context overflow are reported separately. [Ollama v0.40.19 chat handler](https://github.com/ollama/ollama/blob/v0.40.19/server/routes.go)

The development-smoke command runs strategies in a fixed order and keeps the checkpoint loaded. Its recordings verify the harness. Model warmup and prompt reuse affect these timings.
