import json
from pathlib import Path
import sys
from zipfile import ZipFile

directory = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
stages = ("token-cutoff", "output-recovery", "lean-catalog")


def load_run(path):
    with ZipFile(path) as archive:
        plan = json.loads(archive.read("plan.json"))
        summary = json.loads(archive.read("summary.json"))
        report = json.loads(archive.read("routing-report.json"))
        assert summary["status"] == "complete" and summary["recorded"] == len(plan["trials"])
        assert plan["source"]["dirty"] is False
        traces = [json.loads(archive.read(f"traces/{trial['id']}.json")) for trial in plan["trials"]]
        assert all(trace["trial"] == trial for trace, trial in zip(traces, plan["trials"]))
        assert not report["incompleteGroups"]
        return plan, report, traces


def key(row):
    trial = row["trial"]
    return tuple(trial[field] for field in ("taskId", "model", "seed", "catalogSize", "strategy", "phase", "repetition"))


def compact(row):
    episode = row["episode"]
    metrics = row["metrics"]
    return {
        "trial": row["trial"]["id"], "exact": episode["exact"], "outcome": episode["outcome"],
        "routing": episode.get("routing"), "elapsedMs": metrics["measured"]["elapsedMs"],
        "tokens": metrics["measured"]["totalTokens"], "toolCalls": metrics["underlyingInvocations"],
        "modelCalls": metrics["modelCalls"], "duplicateScripts": metrics["duplicateScripts"],
        "guestErrors": [event["output"].get("errorCode") or event["output"]["error"]
                        for event in episode["events"] if event["kind"] == "sandbox"
                        and (event.get("output") or {}).get("ok") is False],
    }


baseline_plan, _, baseline_traces = load_run(directory.parent / "m5-adaptive-smoke" / "traces.zip")
prior = {key(row): row for row in baseline_traces}
stages_out = {}
repeat = []
for stage in stages:
    plan, report, traces = load_run(directory / (stage + ".zip"))
    assert plan["host"] == baseline_plan["host"]
    stages_out[stage] = {"config": plan["config"], "source": plan["source"], "report": report}
    if stage == "lean-catalog":
        continue
    for row in traces:
        before = prior[key(row)]
        assert before["model"]["digest"] == row["model"]["digest"]
        assert before["model"]["version"] == row["model"]["version"]
        assert before["residency"]["context_length"] == row["residency"]["context_length"]
        for field in ("instruction", "catalogOrderSha256", "budget", "expected", "schemaMode", "fixture"):
            assert before["episode"].get(field) == row["episode"].get(field), field
        repeat.append({
            "stage": stage, "task": row["trial"]["taskId"], "strategy": row["trial"]["strategy"],
            "originalArmOrder": before["trial"]["order"], "newArmOrder": row["trial"]["order"],
            "before": compact(before), "after": compact(row),
        })

assert sum(row["report"]["recordedTrials"] for row in stages_out.values()) == 16
assert len(repeat) == 12
json.dump({"formatVersion": 1, "stages": stages_out, "repeat": repeat}, sys.stdout, indent=2)
sys.stdout.write("\n")
