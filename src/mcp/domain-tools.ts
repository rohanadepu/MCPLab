import { setTimeout as delay } from "node:timers/promises";
import type { JSONObject, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { makeFixtures } from "./fixtures.ts";
import type { FixtureProfile } from "./fixtures.ts";

export const toolsets = {
  operations: ["delivery", "observability"],
  business: ["commerce", "analytics"],
  support: ["support"],
} as const;
export type Toolset = keyof typeof toolsets;
export const domains = [...toolsets.operations, ...toolsets.business, ...toolsets.support] as const;
export type Domain = typeof domains[number];
export const faults = ["list_incidents_once", "support_create_lost_response", "support_second_update_lost_response",
  "support_comment_lost_response", "support_stale_update", "support_draft_promoted"] as const;
export type Fault = typeof faults[number];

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

  if (domain === "commerce") {
    const { customers, orders, lines, stock, refunds } = fixtures.commerce;
    const customerId = text.describe("Exact customer ID, such as customer-1");
    const orderId = text.describe("Exact order ID, such as order-1-1");
    const orderStatus = z.enum(["paid", "shipped", "canceled"]);
    const order = z.object({ id: text, customerId, date, status: orderStatus });
    const line = z.object({ orderId, sku: text, unitPriceCents: z.number().int(), quantity: z.number().int() });
    const refund = z.object({ orderId, amountCents: z.number().int(), status: z.enum(["issued", "pending"]) });
    const level = z.object({ sku: text, warehouse: text, onHand: z.number().int(), reserved: z.number().int() });
    register("get_customer", "Read the current account tier and region for a customer by ID.", z.strictObject({
      id: customerId,
    }), z.object({ id: customerId, name: text, tier: text, region: text }), ({ id }) => customers.find(row => row.id === id));
    register("list_orders", "List current customer orders newest first, optionally filtered by status.", z.strictObject({
      customerId, status: orderStatus.optional(), ...queryPage,
    }), pageSchema(order), ({ customerId, status, cursor, limit }) => page(orders.filter(row =>
      row.customerId === customerId && (!status || row.status === status)), cursor, pageLimit(limit)));
    register("list_order_lines", "Return all order line items with quantity and unit price in integer cents.", z.strictObject({
      orderId,
    }), z.object({ items: z.array(line) }), ({ orderId }) => ({ items: lines.filter(row => row.orderId === orderId) }));
    register("get_stock_level", "Read live on-hand and reserved inventory for one SKU and warehouse.", z.strictObject({
      sku: text, warehouse: z.enum(["west", "east"]),
    }), level, ({ sku, warehouse }) => stock.find(row => row.sku === sku && row.warehouse === warehouse));
    register("list_order_refunds", "Return all issued and pending refunds, in integer cents, for one order.", z.strictObject({
      orderId,
    }), z.object({ items: z.array(refund) }), ({ orderId }) => ({ items: refunds.filter(row => row.orderId === orderId) }));
    return;
  }

  if (domain === "analytics") {
    const { experiments, cohorts, metrics, events, definitions } = fixtures.analytics;
    const experimentId = text.describe("Exact experiment ID, such as exp-1");
    const cohortId = text.describe("Exact cohort ID, such as cohort-1-1");
    register("list_experiments", "List product experiments, optionally filtered by exact slug.", z.strictObject({
      slug: text.optional(),
    }), z.object({ items: z.array(z.object({ id: experimentId, slug: text, state: text })) }), ({ slug }) => ({
      items: experiments.filter(row => !slug || row.slug === slug),
    }));
    register("list_experiment_cohorts", "Find experiment cohorts and their control or variant labels.", z.strictObject({
      experimentId,
    }), z.object({ items: z.array(z.object({ id: cohortId, experimentId, label: text })) }), ({ experimentId }) => ({
      items: cohorts.filter(row => row.experimentId === experimentId),
    }));
    register("get_cohort_metrics", "Read daily visits and signups for one cohort in an inclusive date range.", z.strictObject({
      cohortId, from: date.optional(), to: date.optional(),
    }), z.object({ items: z.array(z.object({
      cohortId, date, visits: z.number().int(), signups: z.number().int(),
    })) }), ({ cohortId, from, to }) => ({ items: metrics.filter(row =>
      row.cohortId === cohortId && (!from || row.date >= from) && (!to || row.date <= to)) }));
    register("list_session_events", "Return all recorded session events for a cohort, with event names and diagnostic details.",
      z.strictObject({ cohortId }), z.object({ items: z.array(z.object({ cohortId, event: text, detail: text })) }),
      ({ cohortId }) => ({ items: events.filter(row => row.cohortId === cohortId) }));
    register("get_metric_definition", "Read the official numerator and denominator fields for a product metric.", z.strictObject({
      metric: text,
    }), z.object({ metric: text, numerator: text, denominator: text }), ({ metric }) => definitions.find(row => row.metric === metric));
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
