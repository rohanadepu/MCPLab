# MCP Dispatch follow-up

The follow-up ran 16 new attempts across four matched cases on the same 24 GB M5 MacBook Air and Qwen3.5 4B checkpoint. It evaluates a provisional 2,000-token cap on the estimated full-catalog schema and a structured correction for oversized JavaScript results. The two calibration cases and the failed rollup repeat conditions from the first experiment. The issue lookup is a separate input-only case. [First experiment](../m5-adaptive-smoke/README.md) · [Router design and related work](../../docs/mcp-dispatch.md)

| Case | Original MCP Dispatch route | Updated MCP Dispatch route | Original tokens | Updated tokens |
| --- | --- | --- | ---: | ---: |
| Deployment lookup, 10 tools | Traditional MCP | Search | 8,717 | 6,723 |
| Release commit comparison, 10 tools | Traditional MCP | Search | 9,029 | 4,194 |
| Verbose incident rollup, 25 tools | Code Mode, turn budget exhausted | Code Mode, exact | 15,927 | 13,863 |

Both answers in the token-cutoff comparison stayed exact. The updated route matched the fixed Search arm in tokens and accuracy on those two cases. The revised cutoff was chosen after seeing the original cases, so these replays demonstrate its intended effect.

## Oversized return handling

The original fixed Code Mode and MCP Dispatch arms each made seven calls and repeatedly returned an oversized raw result. The new feedback asks the model to reduce the result inside the script and return the requested fields or counts. In each live retest, the model received that feedback once, revised the scripts, and produced the correct counts in five underlying calls. The raw output and context ceilings stayed fixed. Traditional MCP and Search still hit the context ceiling in this case. The rollup's arm order changed between the original and replay, so latency comparisons are exploratory.

## Smaller input-only schemas

On the separate 10-tool issue lookup, the router selected Traditional MCP. All four arms submitted the correct result. Traditional and MCP Dispatch used 4,853 tokens each, Search used 2,836, and Code Mode used 3,778. The schema estimate correctly predicted that direct tools fit. The real per-turn cost still favored search. Measure the direct-call cutoff against more unseen catalogs and consider a host-selected short list of direct tools.

## Recordings

The archives contain 16 raw traces, three frozen plans, and their paired reports. The comparison script checks the matched checkpoints, catalogs, task instructions, expected answers, and budgets against the original archive. [Combined report](report.json) · [Checksums](SHA256SUMS)

- [Token-cutoff replay](token-cutoff.zip)
- [Oversized return recovery](output-recovery.zip)
- [Input-only catalog](lean-catalog.zip)

```sh
python3 recordings/m5-adaptive-refined/summarize.py
```
