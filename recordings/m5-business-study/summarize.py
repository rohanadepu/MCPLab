from collections import Counter, defaultdict
from itertools import product
import json
from pathlib import Path
from statistics import median
import sys
from zipfile import ZipFile

archives = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
runs = ("breadth", "seed-catalog", "catalog-control", "checkpoint", "context")
conditions = {}
pairs = []
host = None


def require(condition, message):
    if not condition:
        raise ValueError(message)


def evidence(trace):
    episode = trace.get("episode")
    if episode is None:
        return {"trial": trace["trial"]["id"], "exact": False, "outcome": "setup_error",
                "detail": trace["setupFailure"]}
    metrics = trace["metrics"]
    events = episode["events"]
    successful_tools = {event["name"] for event in events
                        if event["kind"] == "tool" and (event.get("output") or {}).get("ok")}
    discovered = {name for event in events if event["kind"] == "discovery"
                  for name in (event.get("output") or {}).get("value", {}).get("names", [])}
    outcome = episode["outcome"]
    if outcome == "submitted":
        outcome = "exact" if episode["exact"] else "incorrect_answer"
    return {
        "trial": trace["trial"]["id"], "exact": episode["exact"], "outcome": outcome,
        "partial": episode["partial"], "answerFormat": episode.get("answerFormat"),
        "failure": episode.get("failure"), "elapsedMs": round(metrics["measured"]["elapsedMs"], 3),
        "tokens": metrics["measured"]["totalTokens"], "modelCalls": metrics["modelCalls"],
        "underlyingCalls": metrics["underlyingInvocations"], "sandboxErrors": metrics["sandboxErrors"],
        "intermediateBytes": metrics["measured"]["intermediateBytes"],
        "requiredToolsNeverRevealed": sorted(set(episode["requiredTools"]) - discovered),
        "requiredToolsWithoutSuccess": sorted(set(episode["requiredTools"]) - successful_tools),
        "guestErrorCodes": dict(Counter((event.get("output") or {}).get("errorCode", "unspecified")
                                       for event in events if event["kind"] == "sandbox"
                                       and (event.get("output") or {}).get("ok") is False)),
    }


def statistics(rows):
    both = [pair for pair in rows if pair["search"]["exact"] and pair["code"]["exact"]]
    search_only = sum(pair["search"]["exact"] and not pair["code"]["exact"] for pair in rows)
    code_only = sum(pair["code"]["exact"] and not pair["search"]["exact"] for pair in rows)
    deltas = {}
    for key in ("elapsedMs", "tokens", "modelCalls", "underlyingCalls", "intermediateBytes"):
        values = [p["search"][key] - p["code"][key] for p in both
                  if p["search"][key] is not None and p["code"][key] is not None]
        deltas[key] = {"n": len(values), "median": round(median(values), 3) if values else None,
                       "searchLower": sum(value < 0 for value in values),
                       "codeLower": sum(value > 0 for value in values)}
    return {
        "pairs": len(rows), "searchExact": len(both) + search_only, "codeExact": len(both) + code_only,
        "bothExact": len(both), "searchOnly": search_only, "codeOnly": code_only,
        "neither": len(rows) - search_only - code_only - len(both),
        "searchOutcomes": dict(Counter(p["search"]["outcome"] for p in rows)),
        "codeOutcomes": dict(Counter(p["code"]["outcome"] for p in rows)),
        "searchMinusCodeWhenBothExact": deltas,
    }


for run in runs:
    with ZipFile(archives / (run + ".zip")) as archive:
        plan = json.loads(archive.read("plan.json"))
        summary = json.loads(archive.read("summary.json"))
        progress = json.loads(archive.read("progress.json"))
        original_report = json.loads(archive.read("head-to-head.json"))
        require(summary["status"] == "complete", f"incomplete {run}")
        require(summary["recorded"] == progress["recorded"] == len(plan["trials"]), f"unexpected count {run}")
        require(not plan["source"]["dirty"], f"dirty source {run}")
        require(host is None or host == plan["host"], f"unexpected host {run}")
        host = plan["host"]
        expected_traces = {"traces/" + trial["id"] + ".json" for trial in plan["trials"]}
        require(expected_traces == {name for name in archive.namelist() if name.startswith("traces/")},
                f"unexpected trace entries in {run}")
        grouped = defaultdict(dict)
        for trial in plan["trials"]:
            trace = json.loads(archive.read("traces/" + trial["id"] + ".json"))
            require(trace["trial"] == trial, "trace identity mismatch " + trial["id"])
            require(trial["strategy"] not in grouped[trial["pairId"]], "duplicate arm")
            grouped[trial["pairId"]][trial["strategy"]] = trace
    for key, group in grouped.items():
        require(set(group) == {"search", "code"}, "incomplete pair " + key)
        first, second = (group[arm] for arm in ("search", "code"))
        config = first["trial"]
        for field in ("model", "taskId", "catalogSize", "seed", "repetition", "catalogSeed"):
            require(config[field] == second["trial"][field], f"mismatched {key} {field}")
        require(first.get("model") == second.get("model"), f"mismatched checkpoint {key}")
        for field in ("catalogOrderSha256", "loadedCatalogSize", "schemaMode", "seed",
                      "budget", "expected", "fixture", "instruction", "toolset"):
            if first["episode"] and second["episode"]:
                require(first["episode"].get(field) == second["episode"].get(field), f"mismatched {key} {field}")
        row = {key: config[key] for key in ("taskId", "taskFamily", "model", "seed", "catalogSize")}
        row["run"] = run
        row["pairId"] = key
        row["searchFirst"] = config["order"] == 1
        row["context"] = plan["config"]["context"]
        row["expected"] = (first["episode"] or second["episode"] or {}).get("expected")
        row["modelDigest"] = (first.get("model") or {}).get("digest")
        for arm, trace in group.items():
            row[arm] = evidence(trace)
        pairs.append(row)
    score = statistics([pair for pair in pairs if pair["run"] == run])
    for name, other in [("pairs", "pairs"), ("bothExact", "bothExact"), ("searchOnly", "searchOnlyExact"),
                        ("codeOnly", "codeOnlyExact"), ("neither", "neitherExact")]:
        require(score[name] == original_report["warm"][other], f"pair counts differ in {run}")
    conditions[run] = {
        "archive": run + ".zip",
        "source": plan["source"], "models": summary["models"], "planned": progress["recorded"],
        "startedAt": summary["startedAt"], "endedAt": summary["endedAt"], "config": plan["config"],
        "score": score,
    }

require(len({c["source"]["commit"] for c in conditions.values()}) == 1, "source differs across the five stages")
def identity(pair):
    return tuple(pair[field] for field in ("model", "seed", "catalogSize", "context", "taskId"))


by_condition = {identity(p): p for p in pairs}
require(len(by_condition) == len(pairs) == 38, "duplicate or missing matrix cell")
small, large = [f"qwen3.5:{size}b-q4_K_M" for size in (2, 4)]
anchor_ids = conditions["catalog-control"]["config"]["tasks"]
for task in anchor_ids:
    for seed, catalog in product([7, 42], [25, 100]):
        require((large, seed, catalog, 16384, task) in by_condition, "incomplete 4B anchor grid")
        require(by_condition[large, seed, catalog, 16384, task]["expected"] ==
                by_condition[large, seed, 25, 16384, task]["expected"],
                f"catalog changes the expected answer for {task}")
    require(by_condition[large, 7, 25, 16384, task]["expected"] ==
            by_condition[small, 7, 25, 16384, task]["expected"],
            f"checkpoint changes the expected answer for {task}")

compact = "analytics-activations-compact"
verbose = "analytics-activations-verbose"
for key in {identity(p)[:-1] for p in pairs}:
    require(by_condition[(*key, compact)]["expected"] == by_condition[(*key, verbose)]["expected"],
            "payload contrast changes answer")

context_comparison = []
for seed, task in product([7, 42], [compact, verbose]):
    standard = by_condition[large, seed, 25, 16384, task]
    expanded = by_condition[large, seed, 25, 32768, task]
    require(standard["expected"] == expanded["expected"], "context changes the expected answer")
    context_comparison.append({"seed": seed, "taskId": task, "context16k": standard, "context32k": expanded})

breadth = [p for p in pairs if p["run"] == "breadth"]
anchors = [p for p in pairs if p["taskId"] in anchor_ids and p["context"] == 16384]
report = {
    "formatVersion": 1, "host": host, "runs": conditions,
    "breadthByDomain": {domain: statistics([p for p in breadth if p["taskId"].startswith(domain + "-")])
                        for domain in ("commerce", "analytics")},
    "anchorCells": [
        {"model": model, "seed": seed, "catalogSize": catalog, **statistics(
            [p for p in anchors if (p["model"], p["seed"], p["catalogSize"]) == (model, seed, catalog)])}
        for model, seed, catalog in sorted({(p["model"], p["seed"], p["catalogSize"]) for p in anchors})
    ],
    "anchorScenarios": {task: statistics([p for p in anchors if p["taskId"] == task]) for task in anchor_ids},
    "contextComparison": context_comparison,
    "pairs": pairs,
}
json.dump(report, sys.stdout, indent=2)
sys.stdout.write("\n")
