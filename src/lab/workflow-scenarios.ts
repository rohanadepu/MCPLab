import { z } from "zod";
import { task } from "./task-definition.ts";

const text = z.string().min(1);
const status = z.enum(["failed", "succeeded"]);
export const workflowPromptStyles = ["brief", "packet"] as const;

export const workflowScenarios = {
  "work-release-readiness": task({
    title: "Release handoff and blocker decision", family: "Dependencies", level: 3,
    instruction: "Prepare the fulfillment release handoff. Read live deployment dep-4-4. List the open critical issues for repo-4 and follow any next cursor. Return deploymentId, status, openCriticalIds, and decision (hold when the deployment failed or any matching issue is open, ready otherwise).",
    capabilities: ["join", "pagination", "decision"], requiredTools: ["get_deployment", "list_issues"],
    schema: z.strictObject({ deploymentId: text, status, openCriticalIds: z.array(text), decision: z.enum(["hold", "ready"]) }),
    solve: data => {
      const deployment = data.deployments.find(row => row.id === "dep-4-4")!;
      const openCriticalIds = data.issues.filter(row => row.repositoryId === "repo-4"
        && row.status === "open" && row.severity === "critical").map(row => row.id);
      return {
        deploymentId: deployment.id, status: status.parse(deployment.status), openCriticalIds,
        decision: deployment.status === "failed" || openCriticalIds.length ? "hold" as const : "ready" as const,
      };
    },
  }),
  "work-stock-promise": task({
    title: "Warehouse promise for a customer order", family: "Dependencies", level: 3, toolset: "business",
    instruction: "Check whether the east warehouse can fulfill order-1-7. Read the order lines and get live inventory in east for every SKU on the order. Available units equal on hand minus reserved. Return availableBySku for all the lines and shortfallSkus for the lines where available is below the ordered quantity.",
    capabilities: ["dependent_calls", "parallel_calls", "filtering"], requiredTools: ["list_order_lines", "get_stock_level"],
    schema: z.strictObject({ availableBySku: z.record(text, z.number().int()), shortfallSkus: z.array(text) }),
    solve: data => {
      const lines = data.commerce.lines.filter(row => row.orderId === "order-1-7");
      const availability = lines.map(line => {
        const stock = data.commerce.stock.find(row => row.sku === line.sku && row.warehouse === "east")!;
        return [line.sku, stock.onHand - stock.reserved] as const;
      });
      const availableBySku = Object.fromEntries(availability);
      return { availableBySku, shortfallSkus: lines.filter(line => line.quantity > availableBySku[line.sku]).map(line => line.sku) };
    },
  }),
} as const;
