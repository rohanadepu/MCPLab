import assert from "node:assert/strict";
import { test } from "node:test";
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
  assert.deepEqual(tools.map(tool => tool.name), ["get_deployment"]);
  assert.ok(tools[0].outputSchema);
  const result = await client.callTool({ name: "get_deployment", arguments: { id: "dep-1-3" } });
  assert.deepEqual(result.structuredContent, {
    id: "dep-1-3", service: "checkout", date: "2026-11-25", status: "failed",
  });

  const missing = await client.callTool({ name: "get_deployment", arguments: { id: "missing" } });
  assert.equal(missing.isError, true);
});
