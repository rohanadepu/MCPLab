import assert from "node:assert/strict";
import { test } from "node:test";
import { runEpisode } from "../src/lab/experiment.ts";
import { measure } from "../src/lab/measurement.ts";
import type { ModelAdapter } from "../src/model/ollama.ts";
import { executeJavaScript } from "../src/sandbox/sandbox.ts";
import { parseAnswer } from "../src/lab/final-answer.ts";

const config = { model: "test", context: 1024, maxOutput: 768, samplingSeed: 7, keepAlive: 0 };
const options = { signal: new AbortController().signal, timeoutMs: 1_500, maxCalls: 8 };
const call = (name: string, args: Record<string, unknown>) => ({ function: { name, arguments: args } });

test("sandbox returns the trailing expression exactly once and awaits async entry points", async () => {
  let invocations = 0;
  const dispatch = async () => { invocations++; return { ok: true, value: { status: "failed" } } as const; };
  const capturedLookup = 'await tools.get_deployment({id: "dep-1-3"})';
  const direct = await executeJavaScript(capturedLookup, ["get_deployment"], dispatch, options);
  assert.deepEqual(direct, { ok: true, value: { status: "failed" }, implicitReturn: true });
  assert.equal(invocations, 1);
  const capturedEntry = 'async function main() { const row = await tools.get_deployment({ id: "dep-1-3" }); return row.status; } main();';
  const asyncValue = await executeJavaScript(capturedEntry, ["get_deployment"], dispatch, options);
  assert.deepEqual(asyncValue, { ok: true, value: "failed", implicitReturn: true });
  assert.equal(invocations, 2);
});

test("sandbox captures bounded guest logging and keeps explicit return authoritative", async () => {
  const noop = async () => ({ ok: true, value: null } as const);
  const source = 'async function main() { return { catalog: 3 }; } main().then(console.log).catch(console.error);';
  const logged = await executeJavaScript(source, [], noop, options);
  assert.deepEqual(logged, { ok: true, value: { catalog: 3 }, resultChannel: "console", implicitReturn: true });
  const explicit = await executeJavaScript('console.log("unused"); return 3;', [], noop, options);
  assert.deepEqual(explicit, { ok: true, value: 3 });
  const tooMuch = await executeJavaScript('console.log("x".repeat(4096));', [], noop, options);
  assert.equal(!tooMuch.ok && tooMuch.errorCode, "missing_result");
});

test("one constrained repair reuses the candidate, consumes budget, and preserves factual mistakes", async () => {
  const answers = ["The deployment succeeded.", "The deployment failed."];
  for (const description of answers) {
    let step = 0;
    const adapter: ModelAdapter = { config, async chat(messages, tools, _signal, request) {
      step++;
      if (step === 1) return { message: { content: "", tool_calls: [
        call("get_deployment", { id: "dep-1-3" }),
      ] } };
      if (step === 2) return { message: { content: description }, done_reason: "stop" };
      assert.equal(tools.length, 0);
      assert.equal(request?.maxOutput, 384);
      assert.ok(request?.format);
      assert.ok(messages[1].content.includes(description));
      // The formatting pass receives the candidate alone. It must preserve an incorrect fact.
      const answer = description.includes("succeeded") ? "succeeded" : "failed";
      return { message: { content: JSON.stringify({ status: answer }) }, eval_count: 10 };
    } };
    const run = await runEpisode(adapter, "deployment-status", "traditional", { seed: 7, latencyMs: 0 });
    assert.equal(run.outcome, "submitted");
    assert.equal(run.answerFormat, "reformatted");
    assert.equal(run.rawCandidate, description);
    assert.equal(run.exact, description.includes("failed"));
    assert.equal(measure(run).modelCalls, 3);
    assert.equal(measure(run).formatRepairCalls, 1);
  }
});

test("complete JSON needs no repair, and truncated empty output has its own failure", async () => {
  const fenced = String.fromCharCode(96).repeat(3);
  assert.deepEqual(parseAnswer(fenced + 'json\n{"status":"failed"}\n' + fenced), { status: "failed" });
  assert.equal(parseAnswer('Answer: {"status":"failed"}'), undefined);
  const adapter: ModelAdapter = { config, async chat() { return { message: { content: "" }, done_reason: "length" }; } };
  const limited = await runEpisode(adapter, "deployment-status", "search", { seed: 7, latencyMs: 0 });
  assert.equal(limited.outcome, "output_limit");
  assert.equal(measure(limited).formatRepairCalls, 0);
});

test("repeating a syntactically failed script stalls, while a transient API error can retry", async () => {
  let step = 0;
  const adapter: ModelAdapter = { config, async chat() {
    const request = step++ === 0 ? call("search_tools", { query: "get deployment" })
      : call("execute_js", { source: "return (;" });
    return { message: { content: "", tool_calls: [request] } };
  } };
  const stalled = await runEpisode(adapter, "deployment-status", "code", { seed: 7, latencyMs: 0 });
  assert.equal(stalled.outcome, "stalled_retries");
  assert.equal(stalled.toolAttempts, 0);
  assert.equal(measure(stalled).duplicateScripts, 2);
  assert.equal(measure(stalled).modelCalls, 4);

  const pending = [
    call("search_tools", { query: "list incidents" }),
    call("execute_js", { source: 'return (await tools.list_incidents({ service: "checkout", limit: 10 })).items.length;' }),
    call("execute_js", { source: 'return (await tools.list_incidents({ service: "checkout", limit: 10 })).items.length;' }),
    call("submit_answer", { count: 3 }),
  ];
  const retrying: ModelAdapter = { config, async chat() {
    const next = pending.shift();
    assert.ok(next);
    return { message: { content: "", tool_calls: [next] } };
  } };
  const recovered = await runEpisode(retrying, "incident-lookup-retry", "code", { seed: 7, latencyMs: 0 });
  assert.equal(recovered.exact, true);
  assert.equal(recovered.toolAttempts, 2);
  assert.equal(measure(recovered).faultRecovered, true);
});

test("strict MCP null argument errors explain the correction and prevent identical retries", async () => {
  let step = 0;
  const adapter: ModelAdapter = { config, async chat() {
    const request = step++ === 0 ? call("search_tools", { query: "list deployments" })
      : call("execute_js", { source: 'return await tools.list_deployments({ service: null });' });
    return { message: { content: "", tool_calls: [request] } };
  } };
  const run = await runEpisode(adapter, "failed-deployments", "code", { seed: 7, latencyMs: 0 });
  assert.equal(run.outcome, "stalled_retries");
  assert.equal(run.toolAttempts, 1);
  const failure = run.events.find(event => event.kind === "sandbox")?.output;
  assert.match(JSON.stringify(failure), /Omit optional fields with no value/);
  assert.equal(measure(run).invalidArguments, 1);
});

test("a caught tool validation error remains actionable when the script yields no result", async () => {
  const broken = `
    async function main() {
      return tools.list_deployments({ service: null, status: "failed", from: "2026-11-23", to: "2026-11-29", limit: 2 });
    }
    main().then(console.log).catch(console.error);
  `;
  const corrected = `
    const counts = {};
    let cursor;
    do {
      const page = await tools.list_deployments({ status: "failed", from: "2026-11-23", to: "2026-11-29", limit: 2, cursor });
      for (const row of page.items) counts[row.service] = (counts[row.service] ?? 0) + 1;
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return { counts };
  `;
  let step = 0;
  const adapter: ModelAdapter = { config, async chat(messages) {
    const last = messages.at(-1)?.content ?? "";
    if (step === 2) assert.match(last, /service: Invalid input: expected string, received null.*Omit optional fields/);
    const commands = [
      call("search_tools", { query: "list deployments" }),
      call("execute_js", { source: broken }),
      call("execute_js", { source: corrected }),
    ];
    const next = commands[step++] ?? call("submit_answer", JSON.parse(last).value);
    return { message: { content: "", tool_calls: [next] } };
  } };
  const run = await runEpisode(adapter, "failed-deployments", "code", { seed: 42, latencyMs: 0 });
  assert.equal(run.exact, true);
  assert.equal(measure(run).invalidArguments, 1);
  assert.ok(run.toolAttempts > 2);
});

test("an oversized sandbox result can be reduced without rerunning the identical script", async () => {
  const raw = call("execute_js", { source: 'return await tools.list_incident_events({ incidentId: "inc-1-2" });' });
  const reduced = call("execute_js", { source: `
    const counts = {};
    for (const incidentId of ["inc-1-2", "inc-1-3", "inc-2-2", "inc-2-3"]) {
      const { items } = await tools.list_incident_events({ incidentId });
      counts[incidentId] = items.filter(item => item.signature === "downstream_timeout").length;
    }
    return { counts };
  ` });
  const commands = [call("search_tools", { query: "list incident events" }), raw, raw, reduced];
  let step = 0;
  const adapter: ModelAdapter = { config, async chat(messages) {
    const last = messages.at(-1)?.content ?? "";
    if (step === 2) assert.match(last, /output_too_large.*return only the requested fields or counts/);
    if (step === 3) assert.match(last, /duplicate_script.*return only the requested fields or counts/);
    const next = commands[step++] ?? call("submit_answer", JSON.parse(last).value);
    return { message: { content: "", tool_calls: [next] } };
  } };
  const run = await runEpisode(adapter, "event-rollup-verbose", "mcp-dispatch", { seed: 103, latencyMs: 0, catalogSize: 25 });
  assert.equal(run.routing?.strategy, "code");
  assert.equal(run.exact, true);
  assert.equal(run.toolAttempts, 5);
  assert.equal(measure(run).duplicateScripts, 1);
});
