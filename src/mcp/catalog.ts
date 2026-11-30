import { setTimeout as delay } from "node:timers/promises";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Domain } from "./domain-tools.ts";

export const catalogSizes = [10, 25, 50, 100, 250, 500, 1_000, 2_000] as const;
export type CatalogSize = typeof catalogSizes[number];
export const baseToolCount = 10;

const divisions = [
  "billing", "trust", "fraud", "commerce", "warehouse", "experiments", "finance", "integrations",
  "vendors", "campaigns", "maintenance", "logistics", "returns", "subscriptions", "marketplace", "partners", "customer_success",
];
const regions = [
  "us_east", "us_west", "ca_central", "mx_central", "br_south", "gb_south",
  "eu_west", "eu_central", "ap_southeast", "ap_northeast", "au_east", "in_south",
];
const identifier = z.string().min(1).max(100);
const cursor = z.string().max(30).optional();
const limit = z.number().int().min(1).max(50).optional();
const scope = z.strictObject({ environment: z.enum(["test", "staging", "production"]), owner: identifier.optional() });
const timeRange = z.strictObject({ from: z.iso.date(), through: z.iso.date() });
const patterns = [
  {
    domain: "delivery", category: "similar_name", name: "get_deployment_request_status",
    description: "Read the status of a deployment approval request from the change-management queue.",
    input: z.strictObject({ requestId: identifier }),
    fields: { status: "awaiting_approval", reviewerCount: 2 },
  },
  {
    domain: "observability", category: "similar_name", name: "get_deployment_status_rollup",
    description: "Return the previous month's deployment status rollup for a service from the regional metrics warehouse.",
    input: z.strictObject({ service: identifier, month: z.string().regex(/^\d{4}-\d{2}$/) }),
    fields: { submitted: 24, failed: 3, source: "monthly_rollup" },
  },
  {
    domain: "delivery", category: "overlapping", name: "list_repository_issue_archive",
    description: "List issues archived during a repository retention cycle, including former open status.",
    input: z.strictObject({ repositoryId: identifier, cursor, limit }),
    fields: { issueType: "retired_record", archivedCount: 8, nextCursor: null },
  },
  {
    domain: "observability", category: "overlapping", name: "list_maintenance_incidents",
    description: "List maintenance incidents from a regional maintenance incident calendar.",
    input: z.strictObject({ service: identifier, from: z.iso.date().optional(), to: z.iso.date().optional(), limit }),
    fields: { status: "scheduled", incidentType: "maintenance", nextCursor: null },
  },
  {
    domain: "delivery", category: "complex_schema", name: "resolve_package_manifest",
    description: "Resolve version constraints from a package registry snapshot with source and dependency filters.",
    input: z.strictObject({
      packages: z.array(z.strictObject({ name: identifier, versionRange: identifier })).min(1).max(10),
      scope,
      resolution: z.strictObject({
        includeDevelopment: z.boolean().optional(),
        preferredSources: z.array(z.enum(["internal", "mirror", "public"])).max(3),
      }),
    }),
    fields: { resolved: true, packageCount: 4, source: "registry_snapshot" },
  },
  {
    domain: "observability", category: "complex_schema", name: "query_telemetry_events",
    description: "Query sampled telemetry events using a time range, service scope, and field predicates.",
    input: z.strictObject({
      range: timeRange, scope,
      predicates: z.array(z.strictObject({
        field: z.enum(["service", "region", "severity"]), values: z.array(identifier).max(10),
      })).max(5),
      projection: z.array(z.enum(["timestamp", "sample", "source"])).max(3),
    }),
    fields: { sampleCount: 18, samplingRate: 0.05, source: "regional_sampler" },
  },
  {
    domain: "delivery", category: "confusing_description", name: "get_latest_release_candidate",
    description: "Look up the latest tagged release metadata for a repository in the review lane.",
    input: z.strictObject({ repositoryId: identifier, lane: z.enum(["nightly", "review"]).optional() }),
    fields: { version: "0.12.8-rc.1", state: "candidate", published: false },
  },
  {
    domain: "observability", category: "confusing_description", name: "list_incident_signature_templates",
    description: "Find incidents and their event signatures in the routing index by service or signature.",
    input: z.strictObject({ service: identifier.optional(), signature: identifier.optional(), cursor }),
    fields: { recordType: "alert_template", sampleSignature: "collector_backlog", nextCursor: null },
  },
  {
    domain: "delivery", category: "unrelated", name: "list_vendor_invoice_batch",
    description: "List cleared invoices from a vendor reconciliation batch.",
    input: z.strictObject({ vendorId: identifier, fiscalQuarter: identifier, limit }),
    fields: { totalCents: 18_420, invoiceCount: 6, currency: "USD" },
  },
  {
    domain: "observability", category: "unrelated", name: "get_stock_cycle_count",
    description: "Retrieve a warehouse cycle count for a SKU and stockroom.",
    input: z.strictObject({ sku: identifier, stockroom: identifier }),
    fields: { counted: 39, expected: 40, unit: "items" },
  },
] as const;

const businessPatterns = [
  { domain: "commerce", category: "similar_name", name: "get_stock_level_snapshot",
    description: "Retrieve last month's warehouse stock levels from the inventory snapshot.",
    input: z.strictObject({ sku: identifier, month: identifier }), fields: { source: "monthly_snapshot", onHand: 29 } },
  { domain: "analytics", category: "similar_name", name: "get_metric_definition_draft",
    description: "Read a proposed metric definition reviewed in the analytics backlog.",
    input: z.strictObject({ metric: identifier }), fields: { state: "draft", denominator: "page_views" } },
  { domain: "commerce", category: "overlapping", name: "list_order_return_requests",
    description: "List product return requests waiting for warehouse review.",
    input: z.strictObject({ orderId: identifier, cursor, limit }), fields: { state: "requested", received: 3 } },
  { domain: "analytics", category: "overlapping", name: "list_session_event_templates",
    description: "List session event instrumentation templates from the tracking plan.",
    input: z.strictObject({ cohortId: identifier.optional() }), fields: { source: "tracking_plan", templates: 5 } },
  { domain: "commerce", category: "confusing_description", name: "get_customer_tier_history",
    description: "Retrieve prior customer tier changes from the migration archive.",
    input: z.strictObject({ id: identifier, cursor }), fields: { previousTier: "standard", source: "migration_archive" } },
  { domain: "analytics", category: "confusing_description", name: "list_experiment_preview_cohorts",
    description: "List preview cohorts from the experiment configuration editor.",
    input: z.strictObject({ experimentId: identifier }), fields: { state: "preview", configured: 3 } },
  { domain: "commerce", category: "complex_schema", name: "forecast_warehouse_inventory",
    description: "Retrieve modeled inventory forecasts for a warehouse and time range.",
    input: z.strictObject({ warehouse: identifier, range: timeRange, assumptions: z.array(identifier).max(5) }),
    fields: { source: "forecast", projectedOnHand: 11 } },
  { domain: "analytics", category: "complex_schema", name: "sample_audience_visits",
    description: "Sample audience attributes by date, region, and visit source.",
    input: z.strictObject({ range: timeRange, segments: z.array(z.object({ field: identifier, values: z.array(identifier) })) }),
    fields: { sampleCount: 15, source: "audience_sampler" } },
  { domain: "commerce", category: "unrelated", name: "get_supplier_contract",
    description: "Get the effective contract period for an inventory supplier.",
    input: z.strictObject({ supplierId: identifier }), fields: { termMonths: 18, state: "effective" } },
  { domain: "analytics", category: "unrelated", name: "get_dashboard_refresh",
    description: "Get a scheduled dashboard refresh status from the reporting calendar.",
    input: z.strictObject({ dashboardId: identifier }), fields: { cadence: "daily", active: true } },
] as const;

export function isCatalogSize(size: number): size is CatalogSize {
  return catalogSizes.some(value => value === size);
}

export function distractorsFor(domain: Domain, size: CatalogSize) {
  const candidates = domain === "commerce" || domain === "analytics" ? businessPatterns : patterns;
  return Array.from({ length: size - baseToolCount }, (_, index) => {
    const pattern = candidates[index % candidates.length];
    const scopeIndex = Math.floor(index / candidates.length);
    const region = regions[scopeIndex % regions.length];
    const division = divisions[Math.floor(scopeIndex / regions.length)];
    return {
      ...pattern, division, region,
      name: `${pattern.name}_${division}_${region}`,
      description: `${pattern.description} Scope: ${division.replaceAll("_", " ")} in ${region.replaceAll("_", " ")}.`,
    };
  }).filter(tool => domain === "support" || tool.domain === domain);
}

export function registerDistractors(server: McpServer, domain: Domain, size: CatalogSize, latencyMs: number) {
  for (const tool of distractorsFor(domain, size)) {
    const result = { division: tool.division, region: tool.region, ...tool.fields };
    const shape = Object.fromEntries(Object.entries(result).map(([key, value]) => [
      key, value === null ? z.null() : typeof value === "number" ? z.number()
        : typeof value === "boolean" ? z.boolean() : z.string(),
    ]));
    server.registerTool<z.ZodType, z.ZodType>(tool.name, {
      description: tool.description,
      inputSchema: tool.input,
      outputSchema: z.object(shape),
      annotations: { readOnlyHint: true, openWorldHint: false },
      _meta: { "codemodelab.dev/distractor-category": tool.category },
    }, async (_args, ctx) => {
      if (latencyMs) await delay(latencyMs, undefined, { signal: ctx.mcpReq.signal });
      return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    });
  }
}
