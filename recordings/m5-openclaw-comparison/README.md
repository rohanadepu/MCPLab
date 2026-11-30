# CodeModeLab and OpenClaw on the same local model

This 12-attempt comparison used Qwen3.5 4B Q4_K_M in Ollama 0.40.19 on the 24 GB M5 MacBook Air. Both hosts used the same synthetic read-only MCP servers and fixtures. OpenClaw 2026.11.12 ran its structured Tool Search and forced QuickJS Code Mode as separate arms. [Benchmark design](../../docs/openclaw-comparison.md)

| Scoring | CodeModeLab router | OpenClaw Search | OpenClaw Code Mode |
| --- | ---: | ---: | ---: |
| Exact answer as the final JSON object | 3/4 | 1/4 | 0/4 |
| Also accept one correct JSON block inside prose | 3/4 | 3/4 | 0/4 |

The second row permits one fenced JSON block inside a final reply and checks it with the same evaluator. OpenClaw Search used that format for the release diff and inventory totals. Both passed this second check.

| Workflow | CodeModeLab router | OpenClaw Search | OpenClaw Code Mode |
| --- | --- | --- | --- |
| Issue lookup, 10 tools | Exact, 4,853 tokens | Exact, 7,510 tokens | Request cap, 40,680 tokens |
| Release commit comparison, 25 tools | Exact, 4,354 tokens | Correct JSON embedded in prose, 40,400 tokens | Unstructured final answer, 51,265 tokens |
| Verbose incident rollup, 25 tools | Exact, 13,863 tokens | Request cap, 51,522 tokens | Request cap, 41,661 tokens |
| Live inventory, 100 tools | Incorrect, 11,001 tokens | Correct JSON embedded in prose, 53,440 tokens | Request cap, 44,825 tokens |

CodeModeLab used 35% fewer tokens on the jointly exact lookup. Its elapsed time was 4.69 seconds compared with 11.57 seconds for OpenClaw Search, including CLI startup and cleanup. Counting the embedded release JSON, both solved two workflows. CodeModeLab also used 89% fewer tokens on the release case. The forced Code Mode arm had zero jointly exact answers for comparing successful token cost. Tokens shown for failed trials describe spend before failure.

OpenClaw Search found the live stock operation in the 100-tool catalog and produced the correct totals after 20 underlying calls. CodeModeLab's router chose Search and its discovery returned warehouse forecast tools. It submitted incorrect totals. The router alone solved the verbose rollup in this sample. It selected Code Mode, then reduced the results within the sandbox.

These results compare end-to-end host implementations on four workflows with one repetition. Both hosts use the same model, seed, temperature, thinking setting, output cap, and context limit. Each supplies its own prompt, disclosure and execution interface, and additional provider options. Ollama reported the same usage numbers used in the comparison. The answer-format sensitivity and missing shared Code Mode successes limit the conclusion.

## Recordings

The archive includes the frozen plan, progress, and individual traces. Recorded workspace paths are replaced with a placeholder. Traces include model usage and request sizes, final answers, and actual OpenClaw MCP calls. [Trace archive](traces.zip) · [Analysis](report.json) · [Checksum](SHA256SUMS)

```sh
unzip recordings/m5-openclaw-comparison/traces.zip -d results/published-openclaw
node src/lab/openclaw-report.ts results/published-openclaw
```
