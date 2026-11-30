import { setTimeout as delay } from "node:timers/promises";
import type { JSONObject, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { makeFixtures } from "./fixtures.ts";
import type { FixtureProfile } from "./fixtures.ts";

export const domains = ["delivery", "observability"] as const;
export type Domain = typeof domains[number];
export type Fault = "list_incidents_once";

const text = z.string();
const date = z.iso.date();
const status = z.enum(["failed", "succeeded"]);
const deployment = z.object({ id: text, service: text, date, status });
const incident = z.object({ id: text, service: text, date, title: text });
const event = z.object({ incidentId: text, signature: text, message: text });
const repository = z.object({ id: text, name: text, service: text });
const release = z.object({ id: text, repositoryId: text, version: text, date });
const commit = z.object({ id: text, releaseId: text, title: text });
const issue = z.object({ id: text, repositoryId: text, severity: text, status: text, title: text });
const repoId = text.describe("Exact repository ID, e.g. repo-1");
const serviceName = text.describe("Exact service name, e.g. checkout");
const queryPage = {
  cursor: text.regex(/^(0|[1-9]\d{0,5})$/).optional().describe("Cursor from the preceding page"),
  limit: z.number().int().min(1).max(10).optional().describe("Maximum records per page, default 3"),
};

function page<T extends JSONObject>(records: T[], cursor = "0", limit = 3) {
  const start = Number(cursor);
  return {
    items: records.slice(start, start + limit),
    nextCursor: start + limit < records.length ? String(start + limit) : null,
  };
}

function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: text.nullable() });
}

export function registerDomain(
  server: McpServer, domain: Domain, seed: number, latencyMs: number, fault?: Fault, profile: FixtureProfile = {},
) {
  const fixtures = makeFixtures(seed, profile);
  const pageLimit = (limit = 3) => Math.min(limit, profile.pageCap ?? 10);
  let pendingFault = fault === "list_incidents_once";
  function register<Input extends z.ZodType>(
    name: string, description: string, inputSchema: Input, outputSchema: z.ZodType,
    run: (input: z.output<Input>) => JSONObject | undefined,
  ) {
    server.registerTool<z.ZodType, z.ZodType>(name, {
      description, inputSchema, outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    }, async (input, context) => {
      if (latencyMs) await delay(latencyMs, undefined, { signal: context.mcpReq.signal });
      if (pendingFault && name === "list_incidents") {
        pendingFault = false;
        const detail = JSON.stringify({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
        return { isError: true, content: [{ type: "text", text: detail }] };
      }
      const result = run(input as z.output<Input>);
      if (result === undefined) {
        return { isError: true, content: [{ type: "text", text: "No record matched this lookup." }] };
      }
      return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    });
  }

  if (domain === "delivery") {
    register("list_repositories", "List software repositories by exact name, or list all repositories.", z.strictObject({
      name: text.optional().describe("Repository name, e.g. checkout-service"),
    }), z.object({ items: z.array(repository) }), ({ name }) => ({
      items: fixtures.repositories.filter(repo => !name || repo.name === name),
    }));

    register("get_latest_release", "Find the latest software release for a repository.", z.strictObject({
      repositoryId: repoId,
    }), release, ({ repositoryId }) => fixtures.releases.findLast(item => item.repositoryId === repositoryId));

    register("list_release_commits", "List the commits associated with an exact release ID.", z.strictObject({
      releaseId: text.describe("Exact release ID, e.g. rel-1-2"),
    }), z.object({ items: z.array(commit) }), ({ releaseId }) => ({
      items: fixtures.commits.filter(item => item.releaseId === releaseId),
    }));

    register("list_issues", "Page through repository issues. Filter by status or severity.", z.strictObject({
      repositoryId: repoId.optional(),
      status: z.enum(["open", "closed"]).optional(),
      severity: z.enum(["critical", "normal"]).optional(),
      ...queryPage,
    }), pageSchema(issue), ({ repositoryId, status, severity, cursor, limit }) => page(
      fixtures.issues.filter(item => (!repositoryId || item.repositoryId === repositoryId)
        && (!status || item.status === status) && (!severity || item.severity === severity)), cursor, pageLimit(limit),
    ));

    register("get_issue", "Retrieve a single repository issue by exact issue ID.", z.strictObject({
      id: text.describe("Exact issue ID, e.g. issue-1-1"),
    }), issue, ({ id }) => fixtures.issues.find(item => item.id === id));
    return;
  }

  register("get_deployment", "Look up one deployment by its exact ID and return its date, service, and status.", z.strictObject({
    id: text.describe("Exact deployment identifier, e.g. dep-1-3"),
  }), deployment, ({ id }) => fixtures.deployments.find(item => item.id === id));

  register("list_deployments", "Page through deployments filtered by service, status, or inclusive date range.", z.strictObject({
    service: serviceName.optional(), status: status.optional(), from: date.optional(), to: date.optional(),
    ...queryPage,
  }), pageSchema(deployment), ({ service, status, from, to, cursor, limit }) => page(
    fixtures.deployments.filter(item => (!service || item.service === service) && (!status || item.status === status)
      && (!from || item.date >= from) && (!to || item.date <= to)), cursor, pageLimit(limit),
  ));

  register("list_services", "List service names and the IDs of their source repositories.", z.strictObject({}),
    z.object({ items: z.array(z.object({ service: text, repositoryId: text })) }), () => ({
      items: fixtures.repositories.map(repo => ({ service: repo.service, repositoryId: repo.id })),
    }));

  register("list_incidents", "Page through service incidents in an inclusive date range.", z.strictObject({
    service: serviceName.optional(), from: date.optional(), to: date.optional(), ...queryPage,
  }), pageSchema(incident), ({ service, from, to, cursor, limit }) => page(
    fixtures.incidents.filter(item => (!service || item.service === service)
      && (!from || item.date >= from) && (!to || item.date <= to)), cursor, pageLimit(limit),
  ));

  register("list_incident_events", "Read diagnostic events and error signatures for one incident.", z.strictObject({
    incidentId: text.describe("Exact incident ID, e.g. inc-1-2"),
  }), z.object({ items: z.array(event) }), ({ incidentId }) => ({
    items: fixtures.events.filter(item => item.incidentId === incidentId),
  }));
}
