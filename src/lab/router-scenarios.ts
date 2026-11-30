import { z } from "zod";
import { task } from "./task-definition.ts";

const text = z.string().min(1);
const date = z.iso.date();
const count = z.number().int().nonnegative();
const rolloutStatus = z.enum(["failed", "succeeded"]);
const sampledIncidents = ["inc-1-2", "inc-4-2"];
const sampledCohorts = ["cohort-1-2", "cohort-2-1"];

export const routerScenarios = {
  "router-rollout-notice": task({
    title: "Service and date for a rollout", family: "Lookup", level: 1,
    instruction: "For rollout dep-4-4, give its service and calendar date from the live records.",
    capabilities: ["lookup", "ambiguous_discovery"], requiredTools: ["get_deployment"],
    schema: z.strictObject({ service: text, date }),
    solve: data => {
      const row = data.deployments.find(item => item.id === "dep-4-4")!;
      return { service: row.service, date: row.date };
    },
  }),
  "router-tracker-title": task({
    title: "Title and severity for an issue", family: "Lookup", level: 1,
    instruction: "Look up tracker issue-3-2 by ID. Return its title and severity.",
    capabilities: ["lookup"], requiredTools: ["get_issue"],
    schema: z.strictObject({ title: text, severity: text }),
    solve: data => {
      const row = data.issues.find(item => item.id === "issue-3-2")!;
      return { title: row.title, severity: row.severity };
    },
  }),
  "router-release-inventory": task({
    title: "Commit inventory for a specific release", family: "Aggregation", level: 2,
    instruction: "List the commits for release rel-2-1. Return the count and the title of the commit with the lexicographically lowest ID.",
    capabilities: ["lookup", "aggregation"], requiredTools: ["list_release_commits"],
    schema: z.strictObject({ count, firstTitle: text }),
    solve: data => {
      const rows = data.commits.filter(item => item.releaseId === "rel-2-1").sort((a, b) => a.id.localeCompare(b.id));
      return { count: rows.length, firstTitle: rows[0].title };
    },
  }),
  "router-incident-retry-summary": task({
    title: "Incident lookup after a temporary error", family: "Recovery", level: 2,
    instruction: "List identity service incidents on 2026-11-26 only. Retry a temporary failure. Return the matching incident's ID and title.",
    capabilities: ["filtering", "retry"], requiredTools: ["list_incidents"], fault: "list_incidents_once",
    schema: z.strictObject({ incidentId: text, title: text }),
    solve: data => {
      const row = data.incidents.find(item => item.service === "identity" && item.date === "2026-11-26")!;
      return { incidentId: row.id, title: row.title };
    },
  }),
  "router-critical-by-repository": task({
    title: "Critical issues for a named repository", family: "Dependencies", level: 3,
    instruction: "Find repository identity-service by exact name. List its open critical issues, following any cursor. Return the repository ID and all matching issue IDs.",
    capabilities: ["dependent_calls", "pagination"], requiredTools: ["list_repositories", "list_issues"],
    schema: z.strictObject({ repositoryId: text, issueIds: z.array(text) }),
    solve: data => {
      const repositoryId = data.repositories.find(item => item.name === "identity-service")!.id;
      return { repositoryId, issueIds: data.issues.filter(item =>
        item.repositoryId === repositoryId && item.severity === "critical" && item.status === "open").map(row => row.id) };
    },
  }),
  "router-rollout-and-issue": task({
    title: "Independent rollout and issue checks", family: "Fan-out", level: 2,
    instruction: "Fetch deployment dep-1-4 and issue issue-2-3. Return the deployment status and the issue status separately.",
    capabilities: ["parallel_calls", "lookup"], requiredTools: ["get_deployment", "get_issue"],
    schema: z.strictObject({ deploymentStatus: rolloutStatus, issueStatus: text }),
    solve: data => ({
      deploymentStatus: rolloutStatus.parse(data.deployments.find(item => item.id === "dep-1-4")!.status),
      issueStatus: data.issues.find(item => item.id === "issue-2-3")!.status,
    }),
  }),
  "router-sampled-reset-count": task({
    title: "Upstream resets across two detailed incident logs", family: "Payload pressure", level: 4,
    instruction: "Read diagnostic events for inc-1-2 and inc-4-2. Count upstream_reset events for each incident and return counts keyed by incident ID.",
    capabilities: ["parallel_calls", "aggregation", "large_intermediate_results"], requiredTools: ["list_incident_events"],
    fixture: { payload: "verbose" }, schema: z.strictObject({ counts: z.record(text, count) }),
    solve: data => ({ counts: Object.fromEntries(sampledIncidents.map(id => [id,
      data.events.filter(row => row.incidentId === id && row.signature === "upstream_reset").length])) }),
  }),
  "router-sellable-units": task({
    toolset: "business", title: "Sellable west warehouse units", family: "Ambiguous discovery", level: 2,
    instruction: "How many units of lamp-mini can still be sold from the west warehouse today? Subtract reserved units from on-hand units. Return the difference.",
    capabilities: ["lookup", "ambiguous_discovery"], requiredTools: ["get_stock_level"],
    schema: z.strictObject({ available: count }),
    solve: data => {
      const row = data.commerce.stock.find(item => item.sku === "lamp-mini" && item.warehouse === "west")!;
      return { available: row.onHand - row.reserved };
    },
  }),
  "router-pending-refunds": task({
    toolset: "business", title: "Pending portion of a refund ledger", family: "Filtering", level: 2,
    instruction: "For order-3-4, sum refunds still pending. Return the pending total in integer cents.",
    capabilities: ["filtering", "aggregation"], requiredTools: ["list_order_refunds"],
    schema: z.strictObject({ pendingCents: count }),
    solve: data => ({ pendingCents: data.commerce.refunds.filter(row => row.orderId === "order-3-4" && row.status === "pending")
      .reduce((total, row) => total + row.amountCents, 0) }),
  }),
  "router-second-shipment": task({
    toolset: "business", title: "Second-most-recent shipment", family: "Filtering", level: 2,
    instruction: "Find the second newest order with status shipped for customer-3. Return its order ID and date.",
    capabilities: ["filtering", "ranking"], requiredTools: ["list_orders"],
    schema: z.strictObject({ orderId: text, date }),
    solve: data => {
      const row = data.commerce.orders.filter(item => item.customerId === "customer-3" && item.status === "shipped")[1];
      return { orderId: row.id, date: row.date };
    },
  }),
  "router-order-price-range": task({
    toolset: "business", title: "Order’s cheapest and most expensive line", family: "Aggregation", level: 2,
    instruction: "Get the line items for order-1-7. Ignore quantities. Return the lowest and highest unit prices in integer cents.",
    capabilities: ["lookup", "aggregation"], requiredTools: ["list_order_lines"],
    schema: z.strictObject({ lowestCents: count, highestCents: count }),
    solve: data => {
      const prices = data.commerce.lines.filter(row => row.orderId === "order-1-7").map(row => row.unitPriceCents);
      return { lowestCents: Math.min(...prices), highestCents: Math.max(...prices) };
    },
  }),
  "router-signup-formula": task({
    toolset: "business", title: "Fields behind signup rate", family: "Lookup", level: 1,
    instruction: "From the metric registry, find which two source fields define signup_rate. Return the numerator and denominator.",
    capabilities: ["lookup", "ambiguous_discovery"], requiredTools: ["get_metric_definition"],
    schema: z.strictObject({ numerator: text, denominator: text }),
    solve: data => {
      const row = data.analytics.definitions.find(item => item.metric === "signup_rate")!;
      return { numerator: row.numerator, denominator: row.denominator };
    },
  }),
  "router-variant-state": task({
    toolset: "business", title: "Archived experiment and its variant", family: "Dependencies", level: 3,
    instruction: "Find the product experiment with slug help-panel, then list its cohorts. Return the experiment state and the ID of its variant cohort.",
    capabilities: ["dependent_calls", "filtering"], requiredTools: ["list_experiments", "list_experiment_cohorts"],
    schema: z.strictObject({ state: text, variantCohortId: text }),
    solve: data => {
      const experiment = data.analytics.experiments.find(row => row.slug === "help-panel")!;
      const variant = data.analytics.cohorts.find(row => row.experimentId === experiment.id && row.label === "variant")!;
      return { state: experiment.state, variantCohortId: variant.id };
    },
  }),
  "router-peak-visits": task({
    toolset: "business", title: "Busiest day for one cohort", family: "Ranking", level: 2,
    instruction: "For cohort-2-2 on 2026-11-27 through 2026-11-29, report the date with the most visits and the number of visits on that date.",
    capabilities: ["ranking", "filtering"], requiredTools: ["get_cohort_metrics"],
    schema: z.strictObject({ date, visits: count }),
    solve: data => {
      const row = data.analytics.metrics.filter(item => item.cohortId === "cohort-2-2")
        .reduce((best, item) => item.visits > best.visits ? item : best);
      return { date: row.date, visits: row.visits };
    },
  }),
  "router-cohort-dismissals": task({
    toolset: "business", title: "Dismissals across verbose session logs", family: "Payload pressure", level: 4,
    instruction: "Read session events for cohort-1-2 and cohort-2-1. Count dismiss events for each cohort. Return the counts keyed by cohort ID.",
    capabilities: ["parallel_calls", "aggregation", "large_intermediate_results"], requiredTools: ["list_session_events"],
    fixture: { payload: "verbose" }, schema: z.strictObject({ counts: z.record(text, count) }),
    solve: data => ({ counts: Object.fromEntries(sampledCohorts.map(id => [id,
      data.analytics.events.filter(row => row.cohortId === id && row.event === "dismiss").length])) }),
  }),
} as const;
