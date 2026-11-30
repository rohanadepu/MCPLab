# Qwen3.5 9B retest on the MacBook Air

The 9B retest uses the same Q4_K_M quantization family, local Ollama runtime, and CodeModeLab runner as the 4B benchmark. The cases come from the published commerce and product analytics study. [Original traces](../recordings/m5-business-study/README.md)

| Plan | Check | Context | Tools | Seed | Attempts |
| --- | --- | ---: | ---: | ---: | ---: |
| `m5-9b-workflows` | Inventory control, fulfillment, pagination, signup aggregation, compact and verbose log rollups | 16K | 25 | 7 | 12 |
| `m5-9b-discovery` | Live inventory discovery among overlapping tools | 16K | 100 | 7 | 2 |
| `m5-9b-context` | Compact and verbose log rollups | 32K | 25 | 42 | 4 |

Each 9B attempt has a 4B comparison with the same task, seed, catalog, strategy, arm order, budget, and answer schema. Each trial has up to eight model turns, 768 output tokens per request, and 90 seconds of wall time. The 9B checkpoint can change query selection, tool use, generated code, and inference time. The results describe the selected cases and one sample per model and strategy in each condition.

Run the plans serially. Each command takes a new results directory.

```sh
ollama pull qwen3.5:9b-q4_K_M
pnpm lab pilot experiments/m5-9b-workflows.json results/m5-9b-workflows
pnpm lab pilot experiments/m5-9b-discovery.json results/m5-9b-discovery
pnpm lab pilot experiments/m5-9b-context.json results/m5-9b-context
```

[Ollama checkpoint and license](https://ollama.com/library/qwen3.5:9b-q4_K_M)

The 18-attempt retest is complete. [Findings and recordings](../recordings/m5-9b-retest/README.md)
