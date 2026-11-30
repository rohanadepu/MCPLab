# M5 pilot qualification

The qualification run recorded 15 trials on an Apple M5 with 24 GB unified memory, Ollama 0.40.19, and Qwen3.5 4B Q4_K_M. The 12 warm trials matched three strategies across two scenarios, a single seed, and catalogs of 10 and 100 tools. Three additional deployment lookups checked cold starts. The [qualification configuration](../experiments/m5-qualification.json) fixes the 16,384-token context and the answer schema.

| Warm catalog | Traditional MCP | Search-based MCP | Code Mode |
| --- | --- | --- | --- |
| 10 tools | 2 / 2 exact | 2 / 2 exact | 0 / 2 exact |
| 100 tools | 0 / 2 exact | 1 / 2 exact | 0 / 2 exact |

Ollama rejected both 100-tool traditional prompts before inference because they exceeded the configured context. Both progressive strategies continued making model calls at 100 tools. Search earned one exact match and returned an unstructured answer on the other attempt. Code Mode exhausted the turn budget in all four warm qualification cases. These counts cover deployment status and failed-deployment pagination.

The first matched release-and-commit case in the full pilot shows a different result. All three strategies earned exact matches at 10 tools with the 4B checkpoint and dataset seed 7.

| Strategy | Model calls | MCP invocations | Reported input plus output tokens |
| --- | ---: | ---: | ---: |
| Traditional MCP | 3 | 2 | 13,047 |
| Search-based MCP | 4 | 2 | 6,064 |
| Code Mode | 7 | 4 | 11,896 |

Two sandbox errors preceded the exact Code Mode answer. This trial shows how a strategy can reduce total tokens while using more model calls. The qualification run and this single comparison are descriptive. The full pilot spans five scenarios, two checkpoints, and two seeds.
