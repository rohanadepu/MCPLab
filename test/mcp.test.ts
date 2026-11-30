import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { connectDomain } from "../src/mcp/client.ts";
import { makeFixtures } from "../src/mcp/fixtures.ts";

test("seeded fixtures are stable and vary across seeds", () => {
  assert.deepEqual(makeFixtures(7), makeFixtures(7));
  assert.notDeepEqual(makeFixtures(7), makeFixtures(8));
});

test("calls a deployment tool over real MCP stdio", async t => {
  const client = await connectDomain("observability", 7);
  t.after(() => client.close());

  const { tools } = await client.listTools();
  assert.equal(tools.length, 5);
  assert.ok(tools.find(tool => tool.name === "get_deployment")?.outputSchema);
  const result = await client.callTool({ name: "get_deployment", arguments: { id: "dep-1-3" } });
  assert.deepEqual(result.structuredContent, {
    id: "dep-1-3", service: "checkout", date: "2026-11-25", status: "failed",
  });

  const missing = await client.callTool({ name: "get_deployment", arguments: { id: "missing" } });
  assert.equal(missing.isError, true);
});


test("delivery tools chain and observability cursors return subsequent records", async t => {
  const delivery = await connectDomain("delivery", 7);
  t.after(() => delivery.close());
  const observability = await connectDomain("observability", 7);
  t.after(() => observability.close());
  assert.equal((await delivery.listTools()).tools.length, 5);
  const release = await delivery.callTool({
    name: "get_latest_release", arguments: { repositoryId: "repo-1" },
  });
  const { id } = z.object({ id: z.string() }).parse(release.structuredContent);
  assert.equal(id, "rel-1-2");
  const commits = await delivery.callTool({
    name: "list_release_commits", arguments: { releaseId: id },
  });
  assert.ok(z.object({ items: z.array(z.unknown()) }).safeParse(commits.structuredContent).success);
  const page = await observability.callTool({ name: "list_deployments", arguments: { limit: 2 } });
  const pageShape = z.object({ nextCursor: z.string(), items: z.array(z.unknown()) });
  const first = pageShape.parse(page.structuredContent);
  const next = await observability.callTool({
    name: "list_deployments", arguments: { limit: 2, cursor: first.nextCursor },
  });
  assert.equal(first.nextCursor, "2");
  assert.notDeepEqual(first.items, pageShape.parse(next.structuredContent).items);
});

test("distractor catalogs are nested and the largest catalog is discoverable over MCP", async t => {
  const { catalogSizes, distractorsFor } = await import("../src/mcp/catalog.ts");
  const domains = ["delivery", "observability"] as const;
  let previous: string[] = [];
  for (const size of catalogSizes) {
    const entries = domains.flatMap(domain => distractorsFor(domain, size));
    const names = new Set(entries.map(tool => tool.name));
    assert.equal(names.size, size - 10);
    for (const name of previous) assert.ok(names.has(name));
    previous = [...names];
  }
  const clients = await Promise.all(domains.map(domain => connectDomain(domain, 7, 0, 2_000)));
  t.after(() => Promise.all(clients.map(client => client.close())));
  const catalogs = await Promise.all(clients.map(client => client.listTools()));
  assert.equal(new Set(catalogs.flatMap(catalog => catalog.tools.map(tool => tool.name))).size, 2_000);
  const result = await clients[0].callTool({
    name: "list_vendor_invoice_batch_billing_us_east",
    arguments: { vendorId: "vendor-1", fiscalQuarter: "2026-Q4" },
  });
  assert.equal(result.isError, undefined);
  assert.ok(result.structuredContent);
});

test("the incident fault fails once and returns data on the same retry", async t => {
  const client = await connectDomain("observability", 7, 0, 10, "list_incidents_once");
  t.after(() => client.close());
  const call = { name: "list_incidents", arguments: { service: "checkout" } };
  const first = await client.callTool(call);
  assert.equal(first.isError, true);
  assert.match(JSON.stringify(first.content), /TEMPORARILY_UNAVAILABLE/);
  const retry = await client.callTool(call);
  assert.equal(retry.isError, undefined);
  assert.ok(retry.structuredContent);
});
