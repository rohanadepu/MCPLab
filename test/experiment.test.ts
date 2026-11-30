import assert from "node:assert/strict";
import { test } from "node:test";
import { runEpisode } from "../src/lab/experiment.ts";
import type { ModelAdapter } from "../src/model/ollama.ts";

test("Code Mode requires the sandbox even for a revealed business tool", async () => {
  const calls = [
    { name: "search_tools", arguments: { query: "get deployment" } },
    { name: "get_deployment", arguments: { id: "dep-1-3" } },
    { name: "execute_js", arguments: { source: 'return (await tools.get_deployment({ id: "dep-1-3" })).status;' } },
    { name: "submit_answer", arguments: { status: "failed" } },
  ];
  const model: ModelAdapter = {
    config: { model: "test", context: 1024, maxOutput: 256, samplingSeed: 7, keepAlive: 0 },
    async chat(_messages, tools) {
      assert.equal(tools.some(tool => tool.function.name === "get_deployment"), false);
      const next = calls.shift();
      assert.ok(next);
      return { message: { content: "", tool_calls: [{ function: next }] } };
    },
  };

  const result = await runEpisode(model, "deployment-status", "code", { seed: 7, latencyMs: 0 });
  assert.equal(result.exact, true);
  assert.equal(result.toolAttempts, 1);
  assert.ok(result.events.some(event => event.kind === "tool_rejected" && event.name === "get_deployment"));
  const sandbox = result.events.find(event => event.kind === "sandbox");
  const underlying = result.events.find(event => event.kind === "tool");
  assert.ok(sandbox);
  assert.equal(underlying?.parentId, sandbox.id);
});

test("the independent evaluators reward matching records and enforce rank order", async () => {
  const { evaluate } = await import("../src/lab/tasks.ts");
  assert.equal(evaluate("deployment-status", 42, { status: "succeeded" }).exact, true);
  assert.equal(evaluate("recurring-timeouts", 7, { services: ["identity", "catalog", "checkout"] }).exact, true);
  assert.equal(evaluate("recurring-timeouts", 7, { services: ["identity"] }).partial, 1 / 3);
  assert.equal(evaluate("recurring-timeouts", 7, { services: ["identity", "identity"] }).partial, 1 / 3);
  const answer = evaluate("critical-issue-triage", 42, {}).expected;
  assert.ok("ranked" in answer);
  assert.equal(evaluate("critical-issue-triage", 42, { ranked: [...answer.ranked].reverse() }).exact, false);
});

test("the pilot plan pairs strategies across both models, catalog sizes and seeds", async () => {
  const { readFile } = await import("node:fs/promises");
  const { createTrialPlan } = await import("../src/lab/pilot.ts");
  const plan = createTrialPlan(JSON.parse(await readFile(new URL("../experiments/m5-pilot.json", import.meta.url), "utf8")));
  assert.equal(plan.length, 126);
  assert.equal(plan.filter(trial => trial.phase === "warm").length, 120);
  assert.equal(new Set(plan.map(trial => trial.id)).size, plan.length);
  for (let index = 0; index < plan.length; index += 3) {
    const pair = plan.slice(index, index + 3);
    assert.equal(new Set(pair.map(trial => trial.pairId)).size, 1);
    assert.equal(new Set(pair.map(trial => trial.catalogSeed)).size, 1);
    assert.deepEqual(pair.map(trial => trial.strategy).sort(), ["code", "search", "traditional"]);
  }
});
