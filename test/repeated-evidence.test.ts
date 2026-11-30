import assert from "node:assert/strict";
import { test } from "node:test";
import { runEpisode } from "../src/lab/experiment.ts";
import { measure } from "../src/lab/measurement.ts";
import { RepeatedEvidence } from "../src/lab/repeated-evidence.ts";
import type { ModelAdapter } from "../src/model/ollama.ts";

const config = { model: "test", context: 1024, maxOutput: 768, samplingSeed: 7, keepAlive: 0 };
const call = (name: string, args: Record<string, unknown>) => ({ function: { name, arguments: args } });

test("only matching evidence from an earlier turn counts as repeated", () => {
  const tracker = new RepeatedEvidence();
  const args = { b: 0, a: [2, 1] };
  assert.equal(tracker.compare("lookup", args, { count: 1 }, 1), undefined);
  assert.equal(tracker.compare("lookup", { a: [2, 1], b: 0 }, { count: 1 }, 1), undefined);
  assert.equal(tracker.compare("lookup", args, { count: 1 }, 2), 1);
  assert.equal(tracker.compare("lookup", args, { count: 2 }, 3), undefined);
  assert.equal(tracker.compare("lookup", { a: [1, 2], b: 0 }, { count: 2 }, 4), undefined);
});

test("Code Mode can use an earlier result after duplicate feedback", async () => {
  const plan = [
    call("search_tools", { query: "get deployment" }),
    call("execute_js", { source: 'return await tools.get_deployment({ id: "dep-1-3" });' }),
    call("execute_js", { source: 'return await tools.get_deployment({ id: "dep-1-3" });' }),
    call("submit_answer", { status: "failed" }),
  ];
  const model: ModelAdapter = { config, async chat(messages) {
    if (plan.length === 1) assert.match(messages.at(-1)?.content ?? "", /same evidence/);
    const step = plan.shift();
    assert.ok(step);
    return { message: { content: "", tool_calls: [step] } };
  } };
  const result = await runEpisode(model, "deployment-status", "code", { seed: 7, latencyMs: 0, progressGuard: true });
  assert.equal(result.exact, true);
  assert.equal(result.toolAttempts, 2);
  assert.equal(measure(result).repeatedResults, 1);
  assert.equal(measure(result).modelCalls, 4);
});

test("two rounds with only repeated results end in a classified stall", async () => {
  let step = 0;
  const model: ModelAdapter = { config, async chat() {
    return { message: { content: "", tool_calls: [step++ === 0
      ? call("search_tools", { query: "get deployment" })
      : call("get_deployment", { id: "dep-1-3" })] } };
  } };
  const result = await runEpisode(model, "deployment-status", "search", { seed: 7, latencyMs: 0, progressGuard: true });
  assert.equal(result.outcome, "stalled_progress");
  assert.equal(measure(result).repeatedResults, 2);
  assert.equal(result.toolAttempts, 3);
  assert.equal(measure(result).modelCalls, 4);
});

test("Code Mode repetitions with a nested temporary failure can make progress on retry", async () => {
  const source = 'try { await tools.list_incidents({ service: "checkout" }); } catch {} return 1;';
  const plan = [
    call("search_tools", { query: "list incidents" }),
    call("execute_js", { source }),
    call("execute_js", { source }),
    call("submit_answer", { count: 3 }),
  ];
  const model: ModelAdapter = { config, async chat() {
    const step = plan.shift();
    assert.ok(step);
    return { message: { content: "", tool_calls: [step] } };
  } };
  const result = await runEpisode(model, "incident-lookup-retry", "code", { seed: 7, latencyMs: 0, progressGuard: true });
  assert.equal(result.exact, true);
  assert.equal(result.toolAttempts, 2);
  assert.equal(measure(result).faultRecovered, true);
  assert.equal(measure(result).repeatedResults, 0);
});
