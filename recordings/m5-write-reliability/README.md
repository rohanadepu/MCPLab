# Support write reliability retest

This retest reuses the original write stress plans with the same cases, seeds, checkpoint, router source, contexts, and limits. The changes serialize file-backed support writers and require CodeModeLab's live completion check to confirm persisted state and the required tool sequence. The verifier checks the order of dependent calls and the scope of verification reads. OpenClaw continues to use its own host and is scored from the recorded evidence. [Implementation and reproduction](../../docs/write-reliability.md) · [Original stress results](../m5-write-stress/README.md)

## Fault panel

| Mode | Complete before | Complete after | Exact persisted state after |
| --- | ---: | ---: | ---: |
| Frozen Adaptive | 2/4 | 2/4 | 3/4 |
| Experimental Refined Adaptive | 3/4 | 3/4 | 4/4 |
| OpenClaw Search | 2/4 | 3/4 | 4/4 |

The original false close repeated in Frozen Adaptive. The candidate said ticket-2 was closed and the store still showed it open. CodeModeLab emitted `write_unverified`, recorded `state_mismatch`, and withheld the candidate from the submitted answer. Both CodeModeLab modes retained their previous completed fault workflows. OpenClaw completed the conflicting receipt check on this run after previously hitting the request cap. [Fault scores](faults-report.json) · [12 fault traces](faults.zip)

## Replay

```sh
unzip recordings/m5-write-reliability/faults.zip -d results/published-write-reliability-faults
node src/lab/openclaw-report.ts results/published-write-reliability-faults
```

The public GitHub tree matches the MacBook runtime revision in the archive. [Runtime source](https://github.com/rohanadepu/CodeModeLab/tree/661d6aea8cc002161fb3006f054dc5029ab12e42) · [Archive checksums](SHA256SUMS)
