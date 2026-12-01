import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { holdoutScenarios } from "../src/lab/holdout-scenarios.ts";
import { routerScenarios } from "../src/lab/router-scenarios.ts";
import { workflowScenarios } from "../src/lab/workflow-scenarios.ts";
import { finalHoldoutScenarios } from "../src/lab/final-holdout-scenarios.ts";
import { evaluate, tasks } from "../src/lab/tasks.ts";
import type { TaskId } from "../src/lab/tasks.ts";
import { createTrialPlan } from "../src/lab/pilot.ts";
import { headToHead } from "../src/lab/head-to-head.ts";
import { connectDomain } from "../src/mcp/client.ts";
import { toolsets } from "../src/mcp/domain-tools.ts";

test("every scenario has a valid deterministic answer and names real MCP tools", async t => {
  const catalogs = new Map(await Promise.all(Object.entries(toolsets).map(async ([name, domains]) => {
    const clients = await Promise.all(domains.map(domain => connectDomain(domain, 7, 0, 25)));
    t.after(() => Promise.all(clients.map(client => client.close())));
    const catalog = new Set((await Promise.all(clients.map(client => client.listTools())))
      .flatMap(response => response.tools.map(tool => tool.name)));
    assert.equal(catalog.size, 25, name);
    return [name, catalog] as const;
  })));

  assert.ok(Object.keys(tasks).length >= 40);
  assert.ok(new Set(Object.values(tasks).map(item => item.family)).size >= 9);
  for (const id of Object.keys(tasks) as TaskId[]) {
    const catalog = catalogs.get(tasks[id].toolset ?? "operations")!;
    assert.ok(tasks[id].requiredTools.every(name => catalog.has(name)), id);
    for (const seed of [0, 7, 42, 103]) {
      const first = evaluate(id, seed, {}).expected;
      assert.equal(evaluate(id, seed, first).exact, true, id + "/" + seed);
      assert.deepEqual(evaluate(id, seed, {}).expected, first);
    }
  }
  assert.equal(evaluate("cross-service-release-commits", 7, {
    commits: { "repo-1": ["rel-1-2-c3", "rel-1-2-c2", "rel-1-2-c1"], "repo-3": ["rel-3-2-c1", "rel-3-2-c3", "rel-3-2-c2"] },
  }).exact, true);
  for (const [a, b] of [
    ["release-commits", "release-commits-independent"],
    ["deployment-pages-wide", "deployment-pages-narrow"],
    ["event-rollup-compact", "event-rollup-verbose"],
    ["analytics-activations-compact", "analytics-activations-verbose"],
    ["incident-lookup-clean", "incident-lookup-retry"],
  ] as const) {
    for (const seed of [7, 42]) assert.deepEqual(evaluate(a, seed, {}).expected, evaluate(b, seed, {}).expected, a);
  }
});

test("MCP payload and page contrasts keep schema and underlying records equivalent", async t => {
  const [compact, verbose] = await Promise.all([
    connectDomain("observability", 7, 0, 10, undefined, undefined, { payload: "compact", pageCap: 8 }),
    connectDomain("observability", 7, 0, 10, undefined, undefined, { payload: "verbose", pageCap: 2 }),
  ]);
  t.after(() => Promise.all([compact.close(), verbose.close()]));
  assert.deepEqual((await compact.listTools()).tools, (await verbose.listTools()).tools);

  const eventShape = z.object({ items: z.array(z.object({ signature: z.string(), message: z.string() })) });
  const query = { name: "list_incident_events", arguments: { incidentId: "inc-1-2" } };
  const small = eventShape.parse((await compact.callTool(query)).structuredContent).items;
  const large = eventShape.parse((await verbose.callTool(query)).structuredContent).items;
  assert.equal(small.length, 24);
  assert.deepEqual(small.map(event => event.signature), large.map(event => event.signature));
  const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
  assert.ok(bytes(large) > 10 * bytes(small));
  assert.ok(bytes(large) < 64 * 1024);

  const pages = z.object({ items: z.array(z.object({ id: z.string() })), nextCursor: z.string().nullable() });
  const page = async (client: typeof compact, cursor?: string) => pages.parse((await client.callTool({
    name: "list_deployments", arguments: { service: "checkout", from: "2026-11-23", limit: 8, cursor },
  })).structuredContent);
  const full = await page(compact);
  const first = await page(verbose);
  assert.equal(full.nextCursor, null);
  assert.equal(first.nextCursor, "2");
  const second = await page(verbose, first.nextCursor);
  assert.equal(second.nextCursor, null);
  assert.deepEqual([...first.items, ...second.items], full.items);
});

test("the development plan covers its scenario set and counterbalances both strategies", async () => {
  const read = async (name: string) =>
    JSON.parse(await readFile(new URL("../experiments/m5-head-to-head-" + name + ".json", import.meta.url), "utf8"));
  const quick = createTrialPlan(await read("quick"));
  assert.equal(quick.length, 16);
  assert.deepEqual(quick.slice(0, 4).map(row => row.strategy), ["search", "code", "code", "search"]);
  const full = createTrialPlan(await read("full"));
  const heldOut = { ...holdoutScenarios, ...routerScenarios, ...workflowScenarios, ...finalHoldoutScenarios };
  const operations = Object.entries(tasks).filter(([name, definition]) =>
    !definition.toolset && !Object.hasOwn(heldOut, name)).map(([name]) => name);
  assert.equal(full.length, operations.length * 8);
  assert.deepEqual(new Set(full.map(row => row.taskId)), new Set(operations));
  for (let index = 0; index < full.length; index += 2) {
    const [a, b] = full.slice(index, index + 2);
    assert.equal(a.pairId, b.pairId);
    assert.equal(a.catalogSeed, b.catalogSeed);
    assert.equal(a.taskFamily, b.taskFamily);
    assert.notEqual(a.strategy, b.strategy);
  }
});

test("the report uses completed matched pairs and leaves missing token usage unavailable", async t => {
  const dir = await mkdtemp(join(tmpdir(), "codemodelab-report-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, "traces"));
  const identity = { model: "qwen-test", taskId: "deployment-status", catalogSize: 10, seed: 7, repetition: 1, phase: "warm" };
  const search = { ...identity, id: "trial-0001", pairId: "pair-1", strategy: "search" };
  const code = { ...identity, id: "trial-0002", pairId: "pair-1", strategy: "code" };
  const open = { ...identity, id: "trial-0003", pairId: "pair-2", strategy: "search" };
  const metric = {
    modelCalls: 2, sandboxErrors: 0, underlyingInvocations: 1, measured: { totalTokens: 230, elapsedMs: 400 },
  };
  const save = (path: string, data: unknown) => writeFile(join(dir, path), JSON.stringify(data));
  await Promise.all([
    save("plan.json", { trials: [search, code, open, { ...code, id: "trial-0004", pairId: "pair-2" }] }),
    save("progress.json", { recorded: 3 }),
    save("traces/trial-0001.json", { trial: search, episode: { exact: true, outcome: "submitted" }, metrics: metric }),
    save("traces/trial-0002.json", { trial: code, episode: { exact: false, outcome: "turn_budget" },
      metrics: { ...metric, sandboxErrors: 1, measured: { totalTokens: null, elapsedMs: 500 } } }),
    save("traces/trial-0003.json", { trial: open, episode: { exact: true, outcome: "submitted" }, metrics: metric }),
  ]);
  const report = await headToHead(dir);
  assert.equal(report.openPairs, 1);
  assert.equal(report.warm.pairs, 1);
  assert.equal(report.warm.searchOnlyExact, 1);
  assert.equal(report.warm.pairsWhereCodeEncounteredSandboxErrors, 1);
  assert.deepEqual(report.warm.pairedSearchMinusCode.reportedTokens, { n: 0, median: null });
  assert.deepEqual(report.warm.pairedSearchMinusCode.elapsedMs, { n: 1, median: -100 });
});

test("business MCP exposes paged orders and matched compact and verbose analytics", async t => {
  const [commerce, compact, verbose] = await Promise.all([
    connectDomain("commerce", 7, 0, 100, undefined, undefined, { pageCap: 2 }),
    connectDomain("analytics", 7, 0, 100, undefined, undefined, { payload: "compact" }),
    connectDomain("analytics", 7, 0, 100, undefined, undefined, { payload: "verbose" }),
  ]);
  t.after(() => Promise.all([commerce.close(), compact.close(), verbose.close()]));
  const [commerceTools, compactTools, verboseTools] = await Promise.all(
    [commerce, compact, verbose].map(client => client.listTools()),
  );
  assert.equal(commerceTools.tools.length + compactTools.tools.length, 100);
  assert.deepEqual(compactTools.tools, verboseTools.tools);
  const page = z.object({ items: z.array(z.object({ id: z.string(), status: z.string() })), nextCursor: z.string().nullable() });
  const orderIds: string[] = [];
  let cursor: string | undefined;
  for (const expectedCursor of ["2", "4", "6", null]) {
    const result = await commerce.callTool({ name: "list_orders", arguments: { customerId: "customer-3", limit: 10, cursor } });
    const { items, nextCursor } = page.parse(result.structuredContent);
    assert.equal(nextCursor, expectedCursor);
    orderIds.push(...items.map(item => item.id));
    cursor = nextCursor ?? undefined;
  }
  assert.equal(new Set(orderIds).size, 7);
  const query = { name: "list_session_events", arguments: { cohortId: "cohort-1-1" } };
  const rows = z.object({ items: z.array(z.object({ event: z.string(), detail: z.string() })) });
  const [small, large] = await Promise.all([compact, verbose].map(async client =>
    rows.parse((await client.callTool(query)).structuredContent)));
  assert.deepEqual(small.items.map(row => row.event), large.items.map(row => row.event));
  assert.equal(small.items.length, 24);
  const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
  assert.ok(size(large) > 10 * size(small));
  assert.ok(size(large) < 64 * 1024);
});
