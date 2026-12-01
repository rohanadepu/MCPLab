import { z } from "zod";
import { task } from "./task-definition.ts";

const text = z.string().min(1);
const count = z.number().int().nonnegative();
const integer = z.number().int();
const warehouses = ["east", "west"] as const;
const incidentIds = ["inc-2-2", "inc-3-3"] as const;
const requestedDate = "2026-11-28";
const refundOrders = ["order-2-4", "order-2-5"];

export const finalHoldoutScenarios = {
  "final-account-shipment": task({
    title: "Customer shipment handoff", toolset: "business", family: "Dependencies", level: 2,
    instruction: "I’m covering the customer-care queue. Pull the current account tier for customer-3 and their most recent shipped order. The handoff needs tier, orderId, and shipDate, using the date on the order record. Pending and canceled orders should stay out of the result.",
    capabilities: ["lookup", "filtering", "parallel_calls"], requiredTools: ["get_customer", "list_orders"],
    schema: z.strictObject({ tier: text, orderId: text, shipDate: z.iso.date() }),
    solve: data => {
      const customer = data.commerce.customers.find(row => row.id === "customer-3")!;
      const order = data.commerce.orders.find(row => row.customerId === customer.id && row.status === "shipped")!;
      return { tier: customer.tier, orderId: order.id, shipDate: order.date };
    },
  }),
  "final-lamp-allocation": task({
    title: "Choose a warehouse for an item", toolset: "business", family: "Fan-out", level: 2,
    instruction: "Dispatch needs a live inventory check for lamp-mini. Check both east and west. Compute what each warehouse can promise by subtracting reserved units from on-hand units. Return eastAvailable, westAvailable, and preferredWarehouse, with tie when the two numbers are equal. This is for the dispatch handoff.",
    capabilities: ["lookup", "parallel_calls", "aggregation"], requiredTools: ["get_stock_level"],
    schema: z.strictObject({ eastAvailable: integer, westAvailable: integer, preferredWarehouse: z.enum(["east", "west", "tie"]) }),
    solve: data => {
      const [eastAvailable, westAvailable] = warehouses.map(warehouse => {
        const row = data.commerce.stock.find(stock => stock.sku === "lamp-mini" && stock.warehouse === warehouse)!;
        return row.onHand - row.reserved;
      });
      const preferredWarehouse = eastAvailable === westAvailable ? "tie" as const
        : eastAvailable > westAvailable ? "east" as const : "west" as const;
      return { eastAvailable, westAvailable, preferredWarehouse };
    },
  }),
  "final-refund-reconciliation": task({
    title: "Reconcile settled and pending refunds", toolset: "business", family: "Aggregation", level: 2,
    instruction: "The finance queue is reconciling two orders from the same customer. Pull refund records for order-2-4 and order-2-5. Return issuedCentsByOrder and pendingCentsByOrder, each mapping both order IDs to its total in integer cents. Carry zero for an order with no entries of that status. Use the current refund ledger.",
    capabilities: ["parallel_calls", "aggregation", "negative_case"], requiredTools: ["list_order_refunds"],
    schema: z.strictObject({ issuedCentsByOrder: z.record(text, count), pendingCentsByOrder: z.record(text, count) }),
    solve: data => {
      const totals = (status: string) => Object.fromEntries(refundOrders.map(id => [id, data.commerce.refunds
        .filter(row => row.orderId === id && row.status === status).reduce((sum, row) => sum + row.amountCents, 0)]));
      return { issuedCentsByOrder: totals("issued"), pendingCentsByOrder: totals("pending") };
    },
  }),
  "final-product-checkin": task({
    title: "Read daily variant metrics for an experiment", toolset: "business", family: "Dependencies", level: 3,
    instruction: "Pull the daily check-in for the guided-onboarding experiment. Look up the experiment by slug, find its variant cohort, and read that cohort’s metrics on 2026-11-28. Return experimentId, cohortId, visits, and signups for that date. The product team uses these raw counts in the review.",
    capabilities: ["dependent_calls", "filtering"], requiredTools: ["list_experiments", "list_experiment_cohorts", "get_cohort_metrics"],
    schema: z.strictObject({ experimentId: text, cohortId: text, visits: count, signups: count }),
    solve: data => {
      const experiment = data.analytics.experiments.find(row => row.slug === "guided-onboarding")!;
      const cohort = data.analytics.cohorts.find(row => row.experimentId === experiment.id && row.label === "variant")!;
      const day = data.analytics.metrics.find(row => row.cohortId === cohort.id && row.date === requestedDate)!;
      return { experimentId: experiment.id, cohortId: cohort.id, visits: day.visits, signups: day.signups };
    },
  }),
  "final-release-customer-brief": task({
    title: "Connect a customer issue to its latest release", family: "Dependencies", level: 3,
    instruction: "Support needs a release reference for issue-3-2. Retrieve the live issue by exact ID and look up the latest published release for the repository recorded on that issue. Return issueStatus, repositoryId, releaseId, and version. The customer handoff uses the published release, since the catalog also contains draft candidates and approvals.",
    capabilities: ["dependent_calls", "ambiguous_discovery"], requiredTools: ["get_issue", "get_latest_release"],
    schema: z.strictObject({ issueStatus: text, repositoryId: text, releaseId: text, version: text }),
    solve: data => {
      const issue = data.issues.find(row => row.id === "issue-3-2")!;
      const release = data.releases.findLast(row => row.repositoryId === issue.repositoryId)!;
      return { issueStatus: issue.status, repositoryId: issue.repositoryId, releaseId: release.id, version: release.version };
    },
  }),
  "final-incident-review": task({
    title: "Compare timeout and queue-delay counts in incident logs", family: "Payload pressure", level: 4,
    instruction: "For the incident review, read the detailed diagnostic events for inc-2-2 and inc-3-3. Count the exact signatures downstream_timeout and queue_delay for each incident. Return countsByIncident keyed by both incident IDs, with downstreamTimeout and queueDelay integer counts in each entry. Use the signature fields and include zero counts.",
    capabilities: ["parallel_calls", "aggregation", "large_intermediate_results"], requiredTools: ["list_incident_events"],
    fixture: { payload: "verbose" },
    schema: z.strictObject({ countsByIncident: z.record(text, z.strictObject({ downstreamTimeout: count, queueDelay: count })) }),
    solve: data => ({
      countsByIncident: Object.fromEntries(incidentIds.map(id => {
        const events = data.events.filter(event => event.incidentId === id);
        return [id, {
          downstreamTimeout: events.filter(event => event.signature === "downstream_timeout").length,
          queueDelay: events.filter(event => event.signature === "queue_delay").length,
        }];
      })),
    }),
  }),
} as const;
