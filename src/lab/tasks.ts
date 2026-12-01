import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { evaluationDate, makeFixtures } from "../mcp/fixtures.ts";
import { task } from "./task-definition.ts";
import { holdoutScenarios } from "./holdout-scenarios.ts";
import { routerScenarios } from "./router-scenarios.ts";
import { workflowScenarios } from "./workflow-scenarios.ts";
import { finalHoldoutScenarios } from "./final-holdout-scenarios.ts";
import { supportScenarios } from "./support-scenarios.ts";
import { businessScenarios } from "./business-scenarios.ts";
import { scenarios } from "./scenarios.ts";

const deploymentStatus = z.enum(["failed", "succeeded"]);
const service = z.string().min(1);
const count = z.number().int().nonnegative();
const lookupStart = "2026-11-23";

function elapsedDays(first: string, second: string) {
  return (Date.parse(second) - Date.parse(first)) / 86_400_000;
}

export const tasks = {
  "deployment-status": task({
    title: "Deployment status", family: "Lookup",
    instruction: "Find the status of deployment dep-1-3. Report its status.",
    level: 1,
    capabilities: ["lookup"],
    requiredTools: ["get_deployment"],
    schema: z.strictObject({ status: deploymentStatus }),
    solve: data => ({ status: deploymentStatus.parse(data.deployments.find(item => item.id === "dep-1-3")?.status) }),
  }),
  "release-commits": task({
    title: "Release and commit lookup", family: "Dependencies",
    instruction: "Find the latest release for repository repo-1. Report its version and all associated commit IDs.",
    level: 2,
    capabilities: ["dependent_calls"],
    requiredTools: ["get_latest_release", "list_release_commits"],
    schema: z.strictObject({
      version: z.string(),
      commitIds: z.array(z.string()).describe("Associated commit IDs, in any order"),
    }),
    solve: data => {
      const latest = data.releases.filter(item => item.repositoryId === "repo-1")
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      return {
        version: latest.version,
        commitIds: data.commits.filter(item => item.releaseId === latest.id).map(item => item.id).sort(),
      };
    },
  }),
  "failed-deployments": task({
    title: "Failed deployments by service", family: "Pagination",
    instruction: `Find all failed deployments from ${lookupStart} through ${evaluationDate} inclusive. Use the deployment listing with a page size of 2 and follow every nextCursor. Return counts by service. Include only services with a failure.`,
    level: 3,
    capabilities: ["pagination", "filtering", "aggregation"],
    requiredTools: ["list_deployments"],
    schema: z.strictObject({
      counts: z.record(service, z.number().int().positive()).describe("Map from service name to failure count"),
    }),
    solve: data => {
      const counts: Record<string, number> = {};
      for (const item of data.deployments) {
        if (item.date < lookupStart || item.date > evaluationDate || item.status !== "failed") continue;
        counts[item.service] = (counts[item.service] ?? 0) + 1;
      }
      return { counts };
    },
  }),
  "critical-issue-triage": task({
    title: "Critical issue triage", family: "Recovery",
    instruction: `Find every repository with an open critical issue. For its service, get the latest deployment status and count incidents from ${lookupStart} through ${evaluationDate} inclusive. Return rows ranked by incident count descending, breaking ties by repository ID ascending. If a call reports a temporary error, retry it.`,
    level: 4,
    capabilities: ["join", "parallel_calls", "retry", "ranking"],
    requiredTools: ["list_issues", "list_repositories", "list_deployments", "list_incidents"],
    fault: "list_incidents_once",
    schema: z.strictObject({
      ranked: z.array(z.strictObject({
        repositoryId: z.string(),
        latestStatus: deploymentStatus,
        incidentCount: count,
      })).describe("Rows in rank order"),
    }),
    solve: data => {
      const candidates = new Set(data.issues.filter(issue => issue.status === "open" && issue.severity === "critical")
        .map(issue => issue.repositoryId));
      const ranked = data.repositories.filter(repo => candidates.has(repo.id)).map(repo => {
        const latest = data.deployments.filter(item => item.service === repo.service)
          .reduce((a, b) => a.date > b.date ? a : b);
        return {
          repositoryId: repo.id,
          latestStatus: deploymentStatus.parse(latest.status),
          incidentCount: data.incidents.filter(item => item.service === repo.service
            && item.date >= lookupStart && item.date <= evaluationDate).length,
        };
      }).sort((a, b) => b.incidentCount - a.incidentCount || a.repositoryId.localeCompare(b.repositoryId));
      return { ranked };
    },
  }),
  "recurring-timeouts": task({
    title: "Recurring incident timeouts", family: "Joins and aggregation",
    instruction: `Find services with downstream_timeout in diagnostic events for at least two distinct incidents dated 2026-11-26 through ${evaluationDate}, inclusive. For each candidate service only, check whether it had a failed deployment one or two calendar days before any of those matching incidents. Return just the names of services that satisfy both conditions.`,
    level: 5,
    capabilities: ["large_intermediate_results", "parallel_calls", "conditional_calls", "time_correlation"],
    requiredTools: ["list_incidents", "list_incident_events", "list_deployments"],
    schema: z.strictObject({ services: z.array(service).describe("Matching service names, in any order") }),
    solve: data => {
      const matchingIds = new Set(data.events.filter(item => item.signature === "downstream_timeout").map(item => item.incidentId));
      const services = data.services.filter(name => {
        const matching = data.incidents.filter(item => item.service === name && item.date >= "2026-11-26"
          && item.date <= evaluationDate && matchingIds.has(item.id));
        return matching.length >= 2 && data.deployments.some(deployment =>
          deployment.service === name && deployment.status === "failed" && matching.some(incident => {
            const delta = elapsedDays(deployment.date, incident.date);
            return delta >= 1 && delta <= 2;
          }));
      }).sort();
      return { services };
    },
  }),
  ...scenarios,
  ...businessScenarios,
  ...supportScenarios,
  ...holdoutScenarios,
  ...routerScenarios,
  ...workflowScenarios,
  ...finalHoldoutScenarios,
} as const;

export type TaskId = keyof typeof tasks;

function sameValue(actual: unknown, expected: unknown) {
  if (Array.isArray(actual) && Array.isArray(expected)
    && actual.every(value => typeof value === "string") && expected.every(value => typeof value === "string")) {
    const values = new Set(actual);
    return actual.length === expected.length && expected.every(value => values.has(value));
  }
  return isDeepStrictEqual(actual, expected);
}

function compareFields(actual: unknown, expected: unknown): [matches: number, total: number] {
  if (Array.isArray(actual) && Array.isArray(expected)) {
    const length = Math.max(actual.length, expected.length);
    if (actual.every(item => typeof item === "string") && expected.every(item => typeof item === "string")) {
      const items = new Set(actual);
      return length ? [expected.filter(item => items.has(item)).length, length] : [1, 1];
    }
    return length ? [expected.filter((item, index) => isDeepStrictEqual(actual[index], item)).length, length] : [1, 1];
  }
  if (actual && expected && typeof actual === "object" && typeof expected === "object") {
    const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
    let matches = 0;
    for (const key of keys) if (sameValue(Reflect.get(actual, key), Reflect.get(expected, key))) matches++;
    return keys.size ? [matches, keys.size] : [1, 1];
  }
  return [Number(isDeepStrictEqual(actual, expected)), 1];
}

export function evaluate(taskId: TaskId, seed: number, submitted: unknown) {
  const selected = tasks[taskId];
  const expected = selected.solve(makeFixtures(seed, selected.fixture), seed);
  const parsed = selected.schema.safeParse(submitted);
  if (!parsed.success) return { expected, formatValid: false, exact: false, partial: 0 };
  const answer = parsed.data;
  const [matches, total] = Object.entries(expected).reduce(([hits, units], [key, value]) => {
    const [matched, available] = compareFields(Reflect.get(answer, key), value);
    return [hits + matched, units + available];
  }, [0, 0]);
  return { expected, formatValid: true, exact: matches === total, partial: matches / total };
}
