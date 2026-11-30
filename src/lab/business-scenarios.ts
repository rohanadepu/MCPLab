import { z } from "zod";
import { task } from "./task-definition.ts";
import type { Fixtures } from "./task-definition.ts";

const text = z.string().min(1);
const count = z.number().int().nonnegative();
const firstDay = "2026-11-27";
const lastDay = "2026-11-29";
const cohorts = ["cohort-1-1", "cohort-1-2", "cohort-2-1", "cohort-2-2"];
const products = ["mug-blue", "tote-olive"];

const subtotal = (data: Fixtures, orderId: string) => data.commerce.lines
  .filter(row => row.orderId === orderId)
  .reduce((sum, row) => sum + row.quantity * row.unitPriceCents, 0);

function metricTotals(data: Fixtures, cohortId: string) {
  const visits = data.analytics.metrics.filter(row => row.cohortId === cohortId
    && row.date >= firstDay && row.date <= lastDay);
  return {
    visits: visits.reduce((total, row) => total + row.visits, 0),
    signups: visits.reduce((total, row) => total + row.signups, 0),
  };
}

function activationCount(payload: "compact" | "verbose") {
  return task({
    toolset: "business",
    title: payload === "compact" ? "Cohort activation counts with compact records" : "Cohort activation counts with verbose records",
    family: "Payload pressure",
    instruction: `Count records whose event name is activate in each of these cohorts: ${cohorts.join(", ")}. Return the counts keyed by cohort ID. Count event records, including repeat activations.`,
    level: 4,
    capabilities: ["parallel_calls", "aggregation", "payload_ablation"],
    requiredTools: ["list_session_events"],
    fixture: { payload },
    schema: z.strictObject({ counts: z.record(text, count) }),
    solve: data => ({ counts: Object.fromEntries(cohorts.map(id => [id,
      data.analytics.events.filter(row => row.cohortId === id && row.event === "activate").length,
    ])) }),
  });
}

export const businessScenarios = {
  "commerce-customer-tier": task({
    toolset: "business", title: "Current customer tier", family: "Ambiguous discovery",
    instruction: "Look up customer-2 in the current account records. Return their current membership tier and region.",
    level: 1, capabilities: ["lookup", "ambiguous_discovery"], requiredTools: ["get_customer"],
    schema: z.strictObject({ tier: text, region: text }),
    solve: data => {
      const row = data.commerce.customers.find(item => item.id === "customer-2")!;
      return { tier: row.tier, region: row.region };
    },
  }),
  "commerce-latest-shipment": task({
    toolset: "business", title: "Latest shipped order", family: "Lookup",
    instruction: "Find the latest order for customer-1 that has status shipped. Return the order ID and the order date.",
    level: 1, capabilities: ["lookup", "filtering"], requiredTools: ["list_orders"],
    schema: z.strictObject({ orderId: text, date: z.iso.date() }),
    solve: data => {
      const row = data.commerce.orders.filter(item => item.customerId === "customer-1" && item.status === "shipped")
        .reduce((latest, item) => item.date > latest.date ? item : latest);
      return { orderId: row.id, date: row.date };
    },
  }),
  "commerce-order-subtotal": task({
    toolset: "business", title: "Order line subtotal", family: "Joins and aggregation",
    instruction: "For order-2-5, total the line items by multiplying each quantity by its unit price and summing. Return the subtotal in integer cents.",
    level: 2, capabilities: ["aggregation"], requiredTools: ["list_order_lines"],
    schema: z.strictObject({ subtotalCents: count }),
    solve: data => ({ subtotalCents: subtotal(data, "order-2-5") }),
  }),
  "commerce-refund-ledger": task({
    toolset: "business", title: "Net order value after issued refunds", family: "Joins and aggregation",
    instruction: "Audit order-1-4. Calculate the line-item subtotal and the total issued refunds. Exclude pending refunds. Return the subtotal, issued refund total, and subtotal minus issued refunds, all in integer cents.",
    level: 3, capabilities: ["parallel_calls", "filtering", "aggregation"],
    requiredTools: ["list_order_lines", "list_order_refunds"],
    schema: z.strictObject({ subtotalCents: count, issuedRefundCents: count, netCents: count }),
    solve: data => {
      const subtotalCents = subtotal(data, "order-1-4");
      const issuedRefundCents = data.commerce.refunds.filter(row => row.orderId === "order-1-4" && row.status === "issued")
        .reduce((sum, row) => sum + row.amountCents, 0);
      return { subtotalCents, issuedRefundCents, netCents: subtotalCents - issuedRefundCents };
    },
  }),
  "commerce-stock-fanout": task({
    toolset: "business", title: "Available inventory across warehouses", family: "Fan-out",
    instruction: `Use live warehouse inventory to compute available units (on hand minus reserved) for ${products.join(" and ")} in both east and west. Return the combined available units across the two warehouses for each SKU.`,
    level: 3, capabilities: ["parallel_calls", "aggregation"], requiredTools: ["get_stock_level"],
    schema: z.strictObject({ available: z.record(text, count) }),
    solve: data => ({
      available: Object.fromEntries(products.map(sku => [sku, data.commerce.stock.filter(row => row.sku === sku)
        .reduce((total, row) => total + row.onHand - row.reserved, 0)])),
    }),
  }),
  "commerce-fulfillment-shortfall": task({
    toolset: "business", title: "Fulfillment shortfall by SKU", family: "Dependencies",
    instruction: "Read the line items of order-1-7. For each SKU on the order, check live inventory in the east warehouse. Return the SKUs whose on-hand units minus reserved units are below the ordered quantity. Return an empty list if all lines can be filled.",
    level: 3, capabilities: ["dependent_calls", "parallel_calls", "filtering"],
    requiredTools: ["list_order_lines", "get_stock_level"],
    schema: z.strictObject({ shortfallSkus: z.array(text) }),
    solve: data => ({
      shortfallSkus: data.commerce.stock.filter(row => row.warehouse === "east" && data.commerce.lines.some(line =>
        line.orderId === "order-1-7" && line.sku === row.sku && line.quantity > row.onHand - row.reserved,
      )).map(row => row.sku),
    }),
  }),
  "commerce-order-status-audit": task({
    toolset: "business", title: "Paged customer order audit", family: "Pagination",
    instruction: "Audit all orders for customer-3. Use a page size of 2 and continue until there is no next cursor. Return the counts of paid, shipped, and canceled orders.",
    level: 3, capabilities: ["pagination", "aggregation"], requiredTools: ["list_orders"],
    fixture: { pageCap: 2 },
    schema: z.strictObject({ paid: count, shipped: count, canceled: count }),
    solve: data => {
      const rows = data.commerce.orders.filter(row => row.customerId === "customer-3");
      return {
        paid: rows.filter(row => row.status === "paid").length,
        shipped: rows.filter(row => row.status === "shipped").length,
        canceled: rows.filter(row => row.status === "canceled").length,
      };
    },
  }),
  "analytics-official-metric": task({
    toolset: "business", title: "Official metric definition", family: "Ambiguous discovery",
    instruction: "Find the official definition for the activation_rate product metric. Return its exact numerator and denominator field names.",
    level: 1, capabilities: ["lookup", "ambiguous_discovery"], requiredTools: ["get_metric_definition"],
    schema: z.strictObject({ numerator: text, denominator: text }),
    solve: data => {
      const { numerator, denominator } = data.analytics.definitions.find(row => row.metric === "activation_rate")!;
      return { numerator, denominator };
    },
  }),
  "analytics-named-experiment": task({
    toolset: "business", title: "Control cohort for a named experiment", family: "Dependencies",
    instruction: "Find the product experiment with slug guided-onboarding. Then find its control cohort. Return the experiment ID and the control cohort ID.",
    level: 2, capabilities: ["dependent_calls", "filtering"],
    requiredTools: ["list_experiments", "list_experiment_cohorts"],
    schema: z.strictObject({ experimentId: text, controlCohortId: text }),
    solve: data => {
      const { id } = data.analytics.experiments.find(row => row.slug === "guided-onboarding")!;
      return { experimentId: id, controlCohortId: data.analytics.cohorts.find(row =>
        row.experimentId === id && row.label === "control")!.id };
    },
  }),
  "analytics-signup-change": task({
    toolset: "business", title: "Signup change over a date window", family: "Joins and aggregation",
    instruction: `For cohort-2-1, report the change in daily signup count from ${firstDay} to ${lastDay}. Subtract the first date's signup count from the last date's signup count.`,
    level: 2, capabilities: ["time_correlation", "aggregation"], requiredTools: ["get_cohort_metrics"],
    schema: z.strictObject({ change: z.number().int() }),
    solve: data => {
      const rows = data.analytics.metrics.filter(row => row.cohortId === "cohort-2-1");
      return { change: rows.find(row => row.date === lastDay)!.signups - rows.find(row => row.date === firstDay)!.signups };
    },
  }),
  "analytics-conversion-winner": task({
    toolset: "business", title: "Compare signup conversion rates", family: "Joins and aggregation",
    instruction: `Compare cohort-1-1 and cohort-1-2 from ${firstDay} through ${lastDay} inclusive. For each cohort divide total signups by total visits over that window. Return the ID of the higher-rate cohort, or "tie" if the rates match exactly.`,
    level: 3, capabilities: ["parallel_calls", "aggregation", "ranking"], requiredTools: ["get_cohort_metrics"],
    schema: z.strictObject({ winner: text }),
    solve: data => {
      const first = metricTotals(data, "cohort-1-1");
      const second = metricTotals(data, "cohort-1-2");
      const difference = first.signups * second.visits - second.signups * first.visits;
      return { winner: difference === 0 ? "tie" : difference > 0 ? "cohort-1-1" : "cohort-1-2" };
    },
  }),
  "analytics-signup-fanout": task({
    toolset: "business", title: "Signup totals across four cohorts", family: "Fan-out",
    instruction: `Report total signups from ${firstDay} through ${lastDay} inclusive for each of ${cohorts.join(", ")}. Return the totals keyed by cohort ID.`,
    level: 3, capabilities: ["parallel_calls", "aggregation"], requiredTools: ["get_cohort_metrics"],
    schema: z.strictObject({ totals: z.record(text, count) }),
    solve: data => ({
      totals: Object.fromEntries(cohorts.map(id => [id, metricTotals(data, id).signups])),
    }),
  }),
  "analytics-activations-compact": activationCount("compact"),
  "analytics-activations-verbose": activationCount("verbose"),
} as const;
