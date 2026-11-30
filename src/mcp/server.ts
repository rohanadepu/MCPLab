import { setTimeout as delay } from "node:timers/promises";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { makeFixtures } from "./fixtures.ts";

const status = z.enum(["failed", "succeeded"]);
const lookup = z.object({ id: z.string().describe("Exact deployment identifier, e.g. dep-1-3") });
const deployment = z.object({ id: z.string(), service: z.string(), date: z.string(), status });

const [domain, seedText, latencyText] = process.argv.slice(2);
if (domain !== "observability") throw new Error("Choose the observability server");
const { deployments } = makeFixtures(Number(seedText ?? 1));
const latency = Number(latencyText ?? 0);
if (!Number.isInteger(latency) || latency < 0 || latency > 10_000) throw new Error("Invalid latency");

serveStdio(() => {
  const server = new McpServer({ name: `codemodelab-${domain}`, version: "0.1.0" });
  server.registerTool("get_deployment", {
    description: "Look up one deployment by its exact ID and return its date, service, and status.",
    inputSchema: lookup,
    outputSchema: deployment,
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ id }, context) => {
    if (latency) await delay(latency, undefined, { signal: context.mcpReq.signal });
    const record = deployments.find(item => item.id === id);
    if (!record) {
      return { isError: true, content: [{ type: "text", text: "Unknown deployment ID" }] };
    }
    return { structuredContent: record, content: [{ type: "text", text: JSON.stringify(record) }] };
  });
  return server;
});
