import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runEpisode } from "../src/lab/experiment.ts";
import { createTrialPlan } from "../src/lab/pilot.ts";
import { chooseStrategy } from "../src/lab/routing.ts";
import { evaluate } from "../src/lab/tasks.ts";
import type { TaskId } from "../src/lab/tasks.ts";
import type { ModelAdapter, ToolCall } from "../src/model/ollama.ts";

test("routing uses catalog cost, context, and the instruction", () => {
  assert.equal(chooseStrategy("Find a deployment by ID.", 6_000, 16_384, 768).strategy, "traditional");
  assert.equal(chooseStrategy("Find a deployment by ID.", 12_000, 16_384, 768).strategy, "search");
  assert.equal(chooseStrategy("Find a deployment by ID.", 30_000, 16_384, 768).strategy, "search");
  assert.equal(chooseStrategy("Find a deployment by ID.", 6_000, 4_096, 768).strategy, "search");
  assert.equal(chooseStrategy("Count diagnostic events for each incident.", 30_000, 16_384, 768).strategy, "code");
  assert.equal(chooseStrategy("Read the first event.", 6_000, 16_384, 768).strategy, "traditional");
});

test("MCP Dispatch episodes use the selected tool interface on real MCP servers", async t => {
  const lookup = { name: "get_deployment", arguments: { id: "dep-1-3" } };
  const status = { name: "submit_answer", arguments: { status: "failed" } };
  const cases = [
    {
      mode: "traditional", task: "deployment-status", catalog: 10,
      calls: [lookup, status],
    },
    {
      mode: "search", task: "deployment-status", catalog: 25,
      calls: [{ name: "search_tools", arguments: { query: "get deployment exact identifier" } }, lookup, status],
    },
    {
      mode: "code", task: "event-rollup-compact", catalog: 10,
      calls: [
        { name: "search_tools", arguments: { query: "list incident events" } },
        { name: "execute_js", arguments: { source: 'return await tools.list_incident_events({ incidentId: "inc-1-2" });' } },
        { name: "submit_answer", arguments: evaluate("event-rollup-compact", 7, {}).expected },
      ],
    },
  ] satisfies { mode: string; task: TaskId; catalog: 10 | 25; calls: ToolCall["function"][] }[];

  for (const item of cases) {
    await t.test(item.mode, async () => {
      const calls = [...item.calls];
      const model: ModelAdapter = {
        config: { model: "test", context: 16_384, maxOutput: 768, samplingSeed: 7, keepAlive: 0 },
        async chat(_messages, tools) {
          const call = calls.shift();
          assert.ok(call);
          assert.ok(tools.some(tool => tool.function.name === call.name), call.name);
          if (item.mode === "code") assert.ok(!tools.some(tool => tool.function.name === "list_incident_events"));
          return { message: { content: "", tool_calls: [{ function: call }] } };
        },
      };
      const episode = await runEpisode(model, item.task, "mcp-dispatch", { seed: 7, latencyMs: 0, catalogSize: item.catalog, schemaMode: item.mode === "traditional" ? "input-only" : "input-output" });
      assert.equal(episode.routing?.strategy, item.mode);
      assert.equal(episode.strategy, "mcp-dispatch");
      assert.equal(episode.exact, true, episode.failure);
      assert.equal(episode.events.filter(event => event.kind === "routing").length, 1);
      assert.equal(episode.events.filter(event => event.kind === "model").length, item.calls.length);
      assert.equal(episode.toolAttempts, 1);
    });
  }
});

test("the MCP Dispatch pilot includes four arms and balances their positions", async () => {
  const config = JSON.parse(await readFile(new URL("../experiments/m5-mcp-dispatch-smoke.json", import.meta.url), "utf8"));
  const plan = createTrialPlan(config);
  assert.equal(plan.length, 24);
  for (let index = 0; index < plan.length; index += 4) {
    const group = plan.slice(index, index + 4);
    assert.deepEqual(new Set(group.map(row => row.strategy)), new Set(config.strategies));
    assert.equal(new Set(group.map(row => row.catalogSeed)).size, 1);
  }
  for (const strategy of config.strategies) {
    assert.deepEqual(new Set(plan.slice(0, 16).filter(row => row.strategy === strategy).map(row => row.order)),
      new Set([1, 2, 3, 4]));
  }
});

test("the shortlist exposes selective native tools and retains search on the first request", async () => {
  const call = { name: "get_latest_release", arguments: { repositoryId: "repo-4" } };
  const calls = [call, {
    name: "submit_answer", arguments: evaluate("holdout-release-identification", 19, {}).expected,
  }];
  const exposures: string[][] = [];
  const model: ModelAdapter = {
    config: { model: "test", context: 16_384, maxOutput: 768, samplingSeed: 19, keepAlive: 0 },
    async chat(_messages, tools) {
      exposures.push(tools.map(tool => tool.function.name));
      return { message: { content: "", tool_calls: [{ function: calls.shift()! }] } };
    },
  };
  const episode = await runEpisode(model, "holdout-release-identification", "mcp-dispatch", {
    seed: 19, latencyMs: 0, catalogSize: 10, schemaMode: "input-only", dispatchPolicy: "shortlist",
  });
  assert.equal(episode.exact, true);
  assert.ok(exposures[0].includes("get_latest_release"));
  assert.ok(exposures[0].includes("search_tools"));
  assert.ok(!exposures[0].includes("get_deployment"));
  assert.equal(episode.events.filter(event => event.kind === "discovery").length, 0);
});

test("the refined shortlist favors the exact lookup over its broad listing", async () => {
  const calls = [
    { name: "get_issue", arguments: { id: "issue-3-2" } },
    { name: "submit_answer", arguments: evaluate("router-tracker-title", 306, {}).expected },
  ];
  const model: ModelAdapter = {
    config: { model: "test", context: 16_384, maxOutput: 768, samplingSeed: 306, keepAlive: 0 },
    async chat(_messages, tools) {
      const call = calls.shift()!;
      assert.ok(tools.some(tool => tool.function.name === call.name));
      assert.ok(!tools.some(tool => tool.function.name === "list_issues"));
      return { message: { content: "", tool_calls: [{ function: call }] } };
    },
  };
  const episode = await runEpisode(model, "router-tracker-title", "mcp-dispatch", {
    seed: 306, latencyMs: 0, catalogSize: 25, schemaMode: "input-only", dispatchPolicy: "refined-shortlist",
  });
  assert.equal(episode.exact, true, episode.failure);
  assert.deepEqual(episode.routing?.initiallyRevealed, ["get_issue"]);
});

test("the normal route keeps the frozen policy on a catalog with write tools", async () => {
  const model: ModelAdapter = {
    config: { model: "test", context: 16_384, maxOutput: 768, samplingSeed: 19, keepAlive: 0 },
    async chat() {
      return { message: { content: JSON.stringify(evaluate("support-create-retry", 19, {}).expected) } };
    },
  };
  const options = { seed: 19, latencyMs: 0, catalogSize: 10 } as const;
  const previous = await runEpisode(model, "support-create-retry", "mcp-dispatch", options);
  const current = await runEpisode(model, "support-create-retry", "mcp-dispatch", { ...options, dispatchPolicy: "refined-read-only" });
  assert.deepEqual(current.routing, previous.routing);
  const tools = (episode: typeof current) => Reflect.get(episode.events.find(event => event.kind === "model")!.input as object, "tools");
  assert.deepEqual(tools(current), tools(previous));
});
