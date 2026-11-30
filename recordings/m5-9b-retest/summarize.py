from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys
from zipfile import ZipFile

directory = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
pairs = {"workflows": "breadth", "discovery": "catalog-control", "context": "context"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def load_run(path):
    with ZipFile(path) as archive:
        plan = json.loads(archive.read("plan.json"))
        summary = json.loads(archive.read("summary.json"))
        require(summary["status"] == "complete" and summary["recorded"] == len(plan["trials"]),
                f"incomplete run {path.name}")
        require(plan["source"]["dirty"] is False, f"dirty benchmark source {path.name}")
        expected = {"traces/" + trial["id"] + ".json" for trial in plan["trials"]}
        actual = {name for name in archive.namelist() if name.startswith("traces/")}
        require(expected == actual, f"unexpected trace entries in {path.name}")
        traces = [json.loads(archive.read("traces/" + trial["id"] + ".json")) for trial in plan["trials"]]
        require(all(trace["trial"] == trial for trace, trial in zip(traces, plan["trials"])),
                f"trace identity mismatch in {path.name}")
        return plan, summary, traces


def key(trace):
    trial = trace["trial"]
    fields = ("taskId", "strategy", "seed", "catalogSize", "catalogSeed", "phase", "order", "repetition")
    return tuple(trial[field] for field in fields)


def condensed(row, archive):
    episode = row["episode"]
    metrics = row["metrics"]
    discovered = {name for event in episode["events"] if event["kind"] == "discovery"
                  for name in (event.get("output") or {}).get("value", {}).get("names", [])}
    used = {event["name"] for event in episode["events"]
            if event["kind"] == "tool" and (event.get("output") or {}).get("ok")}
    outcome = episode["outcome"]
    if outcome == "submitted":
        outcome = "exact" if episode["exact"] else "incorrect_answer"
    return {
        "archive": archive, "trialId": row["trial"]["id"], "exact": episode["exact"], "outcome": outcome,
        "failure": episode.get("failure"), "timeoutStage": episode.get("timeoutStage"),
        "submitted": episode.get("submitted"), "answerFormat": episode.get("answerFormat"),
        "elapsedMs": round(metrics["measured"]["elapsedMs"], 3), "tokens": metrics["measured"]["totalTokens"],
        "modelCalls": metrics["modelCalls"], "toolCalls": metrics["underlyingInvocations"],
        "intermediateBytes": metrics["measured"]["intermediateBytes"],
        "requiredToolsNeverRevealed": sorted(set(episode["requiredTools"]) - discovered),
        "requiredToolsWithoutSuccess": sorted(set(episode["requiredTools"]) - used),
        "unexpectedToolSelections": metrics["unexpectedToolSelections"],
        "guestErrorCodes": dict(Counter((event.get("output") or {}).get("errorCode", "unspecified")
                                       for event in episode["events"] if event["kind"] == "sandbox"
                                       and (event.get("output") or {}).get("ok") is False)),
    }


def stats(rows):
    both = [row for row in rows if row["4b"]["exact"] and row["9b"]["exact"]]
    deltas = {}
    for metric in ("elapsedMs", "tokens", "modelCalls", "toolCalls"):
        values = [row["9b"][metric] - row["4b"][metric] for row in both
                  if row["9b"][metric] is not None and row["4b"][metric] is not None]
        deltas[metric] = {"n": len(values), "median": round(median(values), 3) if values else None}
    return {
        "attemptsPerCheckpoint": len(rows),
        "exact4b": sum(row["4b"]["exact"] for row in rows),
        "exact9b": sum(row["9b"]["exact"] for row in rows),
        "newlyExact": sum(row["9b"]["exact"] and not row["4b"]["exact"] for row in rows),
        "regressed": sum(row["4b"]["exact"] and not row["9b"]["exact"] for row in rows),
        "bothExact": len(both), "9bMinus4bWhenBothExact": deltas,
    }


runs = {}
matches = []
for stage, baseline in pairs.items():
    before_name = f"../m5-business-study/{baseline}.zip"
    after_name = f"{stage}.zip"
    before, baseline_summary, baseline_rows = load_run(directory / before_name)
    after, retest_summary, retest_rows = load_run(directory / after_name)
    require(before["host"] == after["host"], "host changed")
    for setting in ("strategies", "context", "maxOutput", "latencyMs",
                    "schemaMode", "progressGuard", "repetitions"):
        require(before["config"].get(setting) == after["config"].get(setting), f"changed setting {setting}")
    originals = {key(row): row for row in baseline_rows}
    for current in retest_rows:
        previous = originals[key(current)]
        cause = current["trial"]["taskId"] + "/" + current["trial"]["strategy"]
        require(previous["model"]["version"] == current["model"]["version"], f"runtime changed {cause}")
        require(previous["model"]["digest"] != current["model"]["digest"], f"model did not change {cause}")
        for row in (previous, current):
            require(row["residency"]["context_length"] == after["config"]["context"], f"context mismatch {cause}")
        for field in ("datasetVersion", "catalogOrderSha256", "loadedCatalogSize", "schemaMode", "budget",
                      "expected", "instruction", "requiredTools", "toolset", "fixture"):
            require(current["episode"].get(field) == previous["episode"].get(field),
                    f"changed {field} for {cause}")
        trial = current["trial"]
        matches.append({
            "stage": stage, "taskId": trial["taskId"], "strategy": trial["strategy"],
            "context": after["config"]["context"], "seed": trial["seed"], "catalogSize": trial["catalogSize"],
            "order": trial["order"], "expected": current["episode"]["expected"],
            "4b": condensed(previous, before_name), "9b": condensed(current, after_name),
        })
    runs[stage] = {"config": after["config"], "source": after["source"], "baselineSource": before["source"],
                   "startedAt": retest_summary["startedAt"], "endedAt": retest_summary["endedAt"],
                   "models": {**baseline_summary["models"], **retest_summary["models"]},
                   "score": stats([row for row in matches if row["stage"] == stage])}

require(len(matches) == 18, "unexpected number of matches")
report = {
    "formatVersion": 1, "host": after["host"], "runs": runs, "overall": stats(matches),
    "byStrategy": {arm: stats([row for row in matches if row["strategy"] == arm])
                   for arm in ("search", "code")},
    "matches": matches,
}
json.dump(report, sys.stdout, indent=2)
sys.stdout.write("\n")
