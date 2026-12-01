# Final read holdout on the M5 MacBook

The refined MCP Dispatch router and Fixed Search each completed **8 of 12** conditions. MCP Dispatch (frozen) completed **7 of 12**. Across the **7 matched conditions both MCP Dispatch and Fixed Search completed**, MCP Dispatch used a median **31.9% fewer total tokens**, **29.5% fewer uncached input plus output tokens**, and took **2.74 seconds less**. Each method completed one condition the other missed.

| Held-out workflow | Catalog | MCP Dispatch | MCP Dispatch (frozen) | Fixed Search |
| --- | ---: | ---: | ---: | ---: |
| Account shipment | 10 | 2/2 | 2/2 | 2/2 |
| Stock allocation | 25 | 0/2 | 0/2 | 0/2 |
| Refund reconciliation | 10 | 2/2 | 1/2 | 1/2 |
| Product experiment check-in | 25 | 2/2 | 2/2 | 2/2 |
| Release customer brief | 100 | 2/2 | 2/2 | 2/2 |
| Incident review | 25 | 0/2 | 0/2 | 1/2 |

The six workflows were defined before execution and each ran with seeds 317 and 864. The router code was frozen. All 36 attempts used local Ollama and `qwen3.5:4b-q4_K_M` on the M5 MacBook, a 32,768-token context, a 768-token output cap, an eight-request budget, and a 90-second deadline. A successful workflow required an exact answer and the expected tool evidence.

The runner reset the model cache before each attempt. Ollama reported zero cached prompt tokens on the first request in all 36 traces. Later requests within an attempt could reuse cached input. Token percentages are medians of per-pair changes relative to the baseline and cover shared successes only. The holdout supports a token-efficiency claim on these read workflows. Its completion counts are tied against Fixed Search. All three approaches missed both stock-allocation cases, and Fixed Search completed only one of the two incident-review cases.

[Preregistered plan](https://github.com/rohanadepu/CodeModeLab/blob/9830b726f4b5b0860e8b489fbac9e31a301c5759/experiments/m5-final-holdout.json) · [Scored report](report.json) · [Full traces](traces.zip) · [Archive checksum](SHA256SUMS)
