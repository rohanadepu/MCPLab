import { z } from "zod";
import { task } from "./task-definition.ts";
import type { Fixtures } from "./task-definition.ts";

const text = z.string().min(1);
const count = z.number().int().nonnegative();
const status = z.enum(["failed", "succeeded"]);
const counts = z.strictObject({ counts: z.record(text, count) });
const ids = z.strictObject({ ids: z.array(text).describe("Matching IDs in any order") });
const statuses = z.strictObject({ statuses: z.record(text, status) });
const releaseAnswer = z.strictObject({
  version: text,
  commitIds: z.array(text).describe("Associated commit IDs in any order"),
});
const days = { incident: "2026-11-26", first: "2026-11-23", last: "2026-11-29", empty: "2026-11-21" };

const deployment = (data: Fixtures, id: string) => data.deployments.find(item => item.id === id)!;
const issue = (data: Fixtures, id: string) => data.issues.find(item => item.id === id)!;
const repository = (data: Fixtures, id: string) => data.repositories.find(item => item.id === id)!;
const latest = <T extends { date: string }>(items: T[]) => items.reduce((a, b) => a.date > b.date ? a : b);
const latestRelease = (data: Fixtures, repositoryId: string) =>
  latest(data.releases.filter(item => item.repositoryId === repositoryId));
const commitIds = (data: Fixtures, releaseId: string) =>
  data.commits.filter(item => item.releaseId === releaseId).map(item => item.id).sort();
const incidents = (data: Fixtures, service: string, from = days.first, to = days.last) =>
  data.incidents.filter(item => item.service === service && item.date >= from && item.date <= to);
const active = (data: Fixtures, repositoryId?: string) =>
  data.issues.filter(item => item.status === "open" && (!repositoryId || item.repositoryId === repositoryId));
const diagnosticCount = (data: Fixtures, incidentId: string, signature: string) =>
  data.events.filter(item => item.incidentId === incidentId && item.signature === signature).length;
const record = <T>(keys: readonly string[], calculate: (key: string) => T) =>
  Object.fromEntries(keys.map(key => [key, calculate(key)]));

function deploymentBatch(title: string, deploymentIds: readonly string[]) {
  return task({
    title, family: "Fan-out",
    instruction: `Look up the current deployment status for each of these exact IDs: ${deploymentIds.join(", ")}. Return the statuses keyed by deployment ID.`,
    level: 2, capabilities: ["parallel_calls"],
    requiredTools: ["get_deployment"], schema: statuses,
    solve: data => ({ statuses: record(deploymentIds, id => status.parse(deployment(data, id).status)) }),
  });
}

function paging(title: string, pageCap: 2 | 8) {
  return task({
    title, family: "Pagination",
    instruction: "List every deployment for checkout and catalog dated 2026-11-23 through 2026-11-29 inclusive. Request a page size of 8 for each service and keep following nextCursor while it is present. Return the total number of deployments for each service.",
    level: 3, capabilities: ["pagination", "parallel_calls", "aggregation"],
    requiredTools: ["list_deployments"], fixture: { pageCap }, schema: counts,
    solve: data => ({ counts: record(["checkout", "catalog"], service =>
      data.deployments.filter(item => item.service === service && item.date >= days.first && item.date <= days.last).length) }),
  });
}

function diagnosticRollup(title: string, payload: "compact" | "verbose") {
  const incidentIds = ["inc-1-2", "inc-1-3", "inc-2-2", "inc-2-3"];
  return task({
    title, family: "Payload pressure",
    instruction: `Read the diagnostic events for incidents ${incidentIds.join(", ")}. Count events with signature downstream_timeout in each incident, including zero counts. Return the counts keyed by incident ID.`,
    level: 4, capabilities: ["parallel_calls", "aggregation", "payload_ablation"],
    requiredTools: ["list_incident_events"], fixture: { payload }, schema: counts,
    solve: data => ({ counts: record(incidentIds, id => diagnosticCount(data, id, "downstream_timeout")) }),
  });
}

function incidentRetry(title: string, fault: boolean) {
  return task({
    title, family: "Recovery",
    instruction: "Count incidents for checkout dated 2026-11-23 through 2026-11-29 inclusive. Follow pagination if present. If a tool reports a temporary error, retry that same request. Return the incident count.",
    level: 2, capabilities: ["filtering", "retry_ablation"],
    requiredTools: ["list_incidents"], fault: fault ? "list_incidents_once" : undefined,
    schema: z.strictObject({ count }),
    solve: data => ({ count: incidents(data, "checkout").length }),
  });
}

export const scenarios = {
  "issue-status-by-id": task({
    title: "Issue escalation lookup", family: "Lookup",
    instruction: "Read issue-4-1. Report its status and severity.", level: 1,
    capabilities: ["lookup"], requiredTools: ["get_issue"],
    schema: z.strictObject({ status: z.enum(["open", "closed"]), severity: z.enum(["normal", "critical"]) }),
    solve: data => {
      const row = issue(data, "issue-4-1");
      return { status: row.status as "open" | "closed", severity: row.severity as "normal" | "critical" };
    },
  }),
  "deployment-service-by-id": task({
    title: "Deployment ownership lookup", family: "Lookup",
    instruction: "Find the service and deployment date for dep-3-4. Return both fields.", level: 1,
    capabilities: ["lookup"], requiredTools: ["get_deployment"],
    schema: z.strictObject({ service: text, date: z.iso.date() }),
    solve: data => {
      const row = deployment(data, "dep-3-4");
      return { service: row.service, date: row.date };
    },
  }),
  "release-version-by-repository": task({
    title: "Latest release version", family: "Lookup",
    instruction: "Get the latest release version for repository repo-3.", level: 1,
    capabilities: ["lookup"], requiredTools: ["get_latest_release"], schema: z.strictObject({ version: text }),
    solve: data => ({ version: latestRelease(data, "repo-3").version }),
  }),
  "empty-incident-window": task({
    title: "Incident-free maintenance window", family: "Lookup",
    instruction: "Return the IDs of any incidents for fulfillment dated 2026-11-21. Return an empty list if no incidents occurred.", level: 1,
    capabilities: ["negative_case"], requiredTools: ["list_incidents"], schema: ids,
    solve: data => ({ ids: incidents(data, "fulfillment", days.empty, days.empty).map(row => row.id) }),
  }),
  "live-status-vs-approval": task({
    title: "Live rollout amid approval lookalikes", family: "Ambiguous discovery",
    instruction: "Using the actual rollout record, report the deployment status for deployment dep-1-3.", level: 1,
    capabilities: ["similar_tools"], requiredTools: ["get_deployment"], schema: z.strictObject({ status }),
    solve: data => ({ status: status.parse(deployment(data, "dep-1-3").status) }),
  }),
  "published-release-vs-candidate": task({
    title: "Published release amid candidate tools", family: "Ambiguous discovery",
    instruction: "Find the version of the latest published release for repository repo-2 using its release record.", level: 1,
    capabilities: ["similar_tools"], requiredTools: ["get_latest_release"], schema: z.strictObject({ version: text }),
    solve: data => ({ version: latestRelease(data, "repo-2").version }),
  }),
  "live-incidents-vs-maintenance": task({
    title: "Service incidents amid maintenance tools", family: "Ambiguous discovery",
    instruction: "Retrieve the recorded service incidents for catalog on 2026-11-26, and return their IDs.", level: 1,
    capabilities: ["similar_tools"], requiredTools: ["list_incidents"], schema: ids,
    solve: data => ({ ids: incidents(data, "catalog", days.incident, days.incident).map(row => row.id) }),
  }),
  "release-commits-independent": task({
    title: "Release and commits with known IDs", family: "Dependencies",
    instruction: "Get the version of the latest release for repository repo-1 and the IDs of the commits belonging to release rel-1-2. Both lookups can start independently. Return the version and commit IDs.",
    level: 2, capabilities: ["parallel_calls", "dependency_ablation"],
    requiredTools: ["get_latest_release", "list_release_commits"], schema: releaseAnswer,
    solve: data => ({ version: latestRelease(data, "repo-1").version, commitIds: commitIds(data, "rel-1-2") }),
  }),
  "release-commits-by-name": task({
    title: "Named repository to latest commits", family: "Dependencies",
    instruction: "Find the repository named identity-service, resolve its latest release using its repository ID, and list the commit IDs for that release. Return the version and commit IDs.",
    level: 3, capabilities: ["dependent_calls"],
    requiredTools: ["list_repositories", "get_latest_release", "list_release_commits"], schema: releaseAnswer,
    solve: data => {
      const release = latestRelease(data, data.repositories.find(item => item.name === "identity-service")!.id);
      return { version: release.version, commitIds: commitIds(data, release.id) };
    },
  }),
  "issue-repository-release": task({
    title: "Issue to repository release", family: "Dependencies",
    instruction: "Read issue-2-2 to identify its repository. Resolve that repository's latest release and retrieve its commit IDs. Return the release version and commit IDs.",
    level: 3, capabilities: ["dependent_calls"],
    requiredTools: ["get_issue", "get_latest_release", "list_release_commits"], schema: releaseAnswer,
    solve: data => {
      const release = latestRelease(data, issue(data, "issue-2-2").repositoryId);
      return { version: release.version, commitIds: commitIds(data, release.id) };
    },
  }),
  "deployment-release-context": task({
    title: "Deployment to release and commit context", family: "Dependencies",
    instruction: "Look up dep-4-3, take its service, resolve the source repository for that service, then find its latest release and the IDs of its commits. Return the release version and commit IDs.",
    level: 4, capabilities: ["dependent_calls", "cross_server_join"],
    requiredTools: ["get_deployment", "list_services", "list_repositories", "get_latest_release", "list_release_commits"],
    schema: releaseAnswer,
    solve: data => {
      const service = deployment(data, "dep-4-3").service;
      const release = latestRelease(data, data.repositories.find(item => item.service === service)!.id);
      return { version: release.version, commitIds: commitIds(data, release.id) };
    },
  }),
  "repository-deployment-latest": task({
    title: "Repository to latest rollout", family: "Dependencies",
    instruction: "Find the source repository named catalog-service and its runtime service. Retrieve that service's deployments, follow pagination, and report the ID and status of its newest deployment by date.",
    level: 3, capabilities: ["dependent_calls", "cross_server_join"],
    requiredTools: ["list_repositories", "list_deployments"],
    schema: z.strictObject({ id: text, status }),
    solve: data => {
      const service = data.repositories.find(item => item.name === "catalog-service")!.service;
      const row = latest(data.deployments.filter(item => item.service === service));
      return { id: row.id, status: status.parse(row.status) };
    },
  }),
  "deployment-status-pair": deploymentBatch("Two independent deployment checks", ["dep-1-1", "dep-2-2"]),
  "deployment-status-quartet": deploymentBatch("Four independent deployment checks", ["dep-1-1", "dep-2-2", "dep-3-4", "dep-4-5"]),
  "deployment-status-octet": deploymentBatch("Eight independent deployment checks", [
    "dep-1-1", "dep-2-2", "dep-3-4", "dep-4-5", "dep-1-4", "dep-2-3", "dep-3-5", "dep-4-2",
  ]),
  "service-incident-counts": task({
    title: "Incident counts across three services", family: "Fan-out",
    instruction: "Count incidents independently for checkout, identity, and fulfillment from 2026-11-23 through 2026-11-29 inclusive. Follow every nextCursor. Return counts keyed by service.",
    level: 3, capabilities: ["parallel_calls", "aggregation", "pagination"], requiredTools: ["list_incidents"], schema: counts,
    solve: data => ({ counts: record(["checkout", "identity", "fulfillment"], service => incidents(data, service).length) }),
  }),
  "multi-repo-active-issues": task({
    title: "Open issues across repository owners", family: "Fan-out",
    instruction: "For repo-1, repo-2, and repo-4, count all open issues separately. Follow cursors where present. Return the counts keyed by repository ID, with zero when appropriate.",
    level: 3, capabilities: ["parallel_calls", "pagination", "aggregation"], requiredTools: ["list_issues"], schema: counts,
    solve: data => ({ counts: record(["repo-1", "repo-2", "repo-4"], id => active(data, id).length) }),
  }),
  "cross-service-release-commits": task({
    title: "Release comparison across services", family: "Fan-out",
    instruction: "Find the latest releases of repo-1 and repo-3 and retrieve their associated commit IDs. Return commit IDs grouped by repository ID.",
    level: 4, capabilities: ["parallel_calls", "dependent_calls"],
    requiredTools: ["get_latest_release", "list_release_commits"],
    schema: z.strictObject({ commits: z.record(text, z.array(text).describe("Commit IDs in any order")) }),
    solve: data => ({ commits: record(["repo-1", "repo-3"], id => commitIds(data, latestRelease(data, id).id)) }),
  }),
  "deployment-pages-wide": paging("Deployment audit with wide pages", 8),
  "deployment-pages-narrow": paging("Deployment audit with narrow pages", 2),
  "global-open-issue-pagination": task({
    title: "Open issue audit over many pages", family: "Pagination",
    instruction: "Read every open issue in the registry with a requested page size of 2. Follow all continuation cursors. Return the unique matching issue IDs.",
    level: 3, capabilities: ["pagination", "filtering"], requiredTools: ["list_issues"],
    fixture: { pageCap: 2 }, schema: ids,
    solve: data => ({ ids: active(data).map(item => item.id).sort() }),
  }),
  "fulfillment-incident-pagination": task({
    title: "Single-service incident pagination", family: "Pagination",
    instruction: "Read all fulfillment incidents from 2026-11-23 through 2026-11-29 inclusive. Request one record per page and follow all continuation cursors. Return matching incident IDs.",
    level: 3, capabilities: ["pagination", "filtering"], requiredTools: ["list_incidents"],
    fixture: { pageCap: 1 }, schema: ids,
    solve: data => ({ ids: incidents(data, "fulfillment").map(item => item.id).sort() }),
  }),
  "cross-service-deployment-audit": task({
    title: "Paginated cross-service rollout audit", family: "Pagination",
    instruction: "Follow the deployment pages for identity and fulfillment from 2026-11-23 through 2026-11-29 inclusive. Request two records per page. Return only the IDs of failed deployments across both services.",
    level: 3, capabilities: ["pagination", "parallel_calls", "filtering"], requiredTools: ["list_deployments"],
    fixture: { pageCap: 2 }, schema: ids,
    solve: data => ({ ids: data.deployments.filter(row => ["identity", "fulfillment"].includes(row.service)
      && row.date >= days.first && row.date <= days.last && row.status === "failed").map(row => row.id).sort() }),
  }),
  "failed-deployment-followup": task({
    title: "Conditional incident follow-up", family: "Conditional calls",
    instruction: "Read deployment dep-1-3. If it failed, count its service's incidents on 2026-11-26. If it succeeded, return null for incidentCount. Return the deployment status and incidentCount.",
    level: 3, capabilities: ["conditional_calls", "dependent_calls"], requiredTools: ["get_deployment", "list_incidents"],
    schema: z.strictObject({ status, incidentCount: count.nullable() }),
    solve: data => {
      const item = deployment(data, "dep-1-3");
      return { status: status.parse(item.status), incidentCount: item.status === "failed"
        ? incidents(data, item.service, days.incident, days.incident).length : null };
    },
  }),
  "open-critical-release-followup": task({
    title: "Conditional release triage for an issue", family: "Conditional calls",
    instruction: "Read issue-4-1. If it is open and critical, return the latest release version of its repository. Otherwise return null for version. Also report whether it qualifies.",
    level: 3, capabilities: ["conditional_calls", "dependent_calls"], requiredTools: ["get_issue", "get_latest_release"],
    schema: z.strictObject({ qualifies: z.boolean(), version: text.nullable() }),
    solve: data => {
      const row = issue(data, "issue-4-1");
      const qualifies = row.status === "open" && row.severity === "critical";
      return { qualifies, version: qualifies ? latestRelease(data, row.repositoryId).version : null };
    },
  }),
  "empty-incident-followup": task({
    title: "Conditional diagnosis with empty results", family: "Conditional calls",
    instruction: "List checkout incidents dated 2026-11-21. If there is an incident, count its diagnostic events. If the listing is empty, return 0. Return the event count.",
    level: 2, capabilities: ["negative_case", "conditional_calls"], requiredTools: ["list_incidents", "list_incident_events"],
    schema: z.strictObject({ count }),
    solve: data => {
      const [match] = incidents(data, "checkout", days.empty, days.empty);
      return { count: match ? data.events.filter(event => event.incidentId === match.id).length : 0 };
    },
  }),
  "failed-services-with-releases": task({
    title: "Fetch release metadata only for failed services", family: "Conditional calls",
    instruction: "Check deployments dep-1-3 and dep-4-5. For each failed deployment, identify its service's source repository and return that repository's latest release version keyed by deployment ID. Omit succeeded deployments.",
    level: 4, capabilities: ["parallel_calls", "conditional_calls", "cross_server_join"],
    requiredTools: ["get_deployment", "list_services", "list_repositories", "get_latest_release"],
    schema: z.strictObject({ versions: z.record(text, text) }),
    solve: data => ({ versions: Object.fromEntries(["dep-1-3", "dep-4-5"].map(id => deployment(data, id))
      .filter(row => row.status === "failed").map(row => [
        row.id, latestRelease(data, data.repositories.find(repo => repo.service === row.service)!.id).version,
      ])) }),
  }),
  "event-rollup-compact": diagnosticRollup("Four-incident event rollup with compact messages", "compact"),
  "event-rollup-verbose": diagnosticRollup("Four-incident event rollup with verbose messages", "verbose"),
  "single-incident-signatures": task({
    title: "Signature histogram for one incident", family: "Payload pressure",
    instruction: "Retrieve diagnostic events for inc-1-2. Return the count for each signature present in the events.",
    level: 3, capabilities: ["aggregation", "large_intermediate_results"],
    requiredTools: ["list_incident_events"], schema: counts,
    solve: data => {
      const events = data.events.filter(row => row.incidentId === "inc-1-2");
      return { counts: record([...new Set(events.map(row => row.signature))], signature =>
        events.filter(row => row.signature === signature).length) };
    },
  }),
  "largest-sampled-signature": task({
    title: "Largest diagnostic signature across incidents", family: "Payload pressure",
    instruction: "Merge the diagnostic events for inc-3-2 and inc-3-3. Return the most frequent signature and its count. Break ties by the signature in ascending alphabetical order.",
    level: 4, capabilities: ["parallel_calls", "aggregation", "ranking"],
    requiredTools: ["list_incident_events"], fixture: { payload: "verbose" },
    schema: z.strictObject({ signature: text, count }),
    solve: data => {
      const events = data.events.filter(row => ["inc-3-2", "inc-3-3"].includes(row.incidentId));
      const ranked = [...new Set(events.map(row => row.signature))].map(signature => ({
        signature, count: events.filter(row => row.signature === signature).length,
      })).sort((a, b) => b.count - a.count || a.signature.localeCompare(b.signature));
      return ranked[0];
    },
  }),
  "incident-lookup-clean": incidentRetry("Incident count without an injected error", false),
  "incident-lookup-retry": incidentRetry("Incident count with one transient error", true),
  "parallel-incident-retry": task({
    title: "Partial retry after independent incident calls", family: "Recovery",
    instruction: "Count the incidents for checkout and identity from 2026-11-23 through 2026-11-29 inclusive. Start those service checks independently, follow cursors, and retry any tool request that reports a temporary error. Return counts keyed by service.",
    level: 4, capabilities: ["parallel_calls", "retry"], requiredTools: ["list_incidents"],
    fault: "list_incidents_once", schema: counts,
    solve: data => ({ counts: record(["checkout", "identity"], service => incidents(data, service).length) }),
  }),
  "retry-pagination": task({
    title: "Resume a paged incident lookup after failure", family: "Recovery",
    instruction: "List all fulfillment incidents from 2026-11-23 through 2026-11-29 inclusive, requesting one record per page. Retry the same request if it returns a temporary error, and follow each cursor through the end. Return the incident IDs.",
    level: 4, capabilities: ["pagination", "retry"], requiredTools: ["list_incidents"],
    fault: "list_incidents_once", fixture: { pageCap: 1 }, schema: ids,
    solve: data => ({ ids: incidents(data, "fulfillment").map(item => item.id).sort() }),
  }),
  "deployment-failure-rate": task({
    title: "Service rollout failure-rate comparison", family: "Joins and aggregation",
    instruction: "Compare checkout and fulfillment rollout failures among deployments dated 2026-11-23 through 2026-11-29 inclusive. Return each service's failed-deployment percentage rounded to an integer.",
    level: 3, capabilities: ["parallel_calls", "arithmetic"], requiredTools: ["list_deployments"],
    schema: z.strictObject({ percentages: z.record(text, count.max(100)) }),
    solve: data => ({ percentages: record(["checkout", "fulfillment"], service => {
      const rows = data.deployments.filter(row => row.service === service && row.date >= days.first && row.date <= days.last);
      return Math.round(100 * rows.filter(row => row.status === "failed").length / rows.length);
    }) }),
  }),
  "critical-issues-with-failed-rollouts": task({
    title: "Intersect critical issue and rollout failures", family: "Joins and aggregation",
    instruction: "Find the repositories that have an open critical issue and whose service had at least one failed deployment on 2026-11-25. Return the matching repository IDs.",
    level: 4, capabilities: ["set_intersection", "cross_server_join"], requiredTools: ["list_issues", "list_services", "list_repositories", "list_deployments"],
    schema: ids,
    solve: data => ({
      ids: data.repositories.filter(repo => active(data, repo.id).some(row => row.severity === "critical")
        && data.deployments.some(row => row.service === repo.service && row.date === "2026-11-25" && row.status === "failed"))
        .map(repo => repo.id).sort(),
    }),
  }),
  "incident-to-deploy-window": task({
    title: "Match incidents to preceding rollouts", family: "Joins and aggregation",
    instruction: "Find checkout incidents from 2026-11-26 through 2026-11-29. Return the IDs of those incidents where checkout had any deployment one or two calendar days earlier. Count an incident once even if there were two matches.",
    level: 4, capabilities: ["time_correlation", "deduplication"],
    requiredTools: ["list_incidents", "list_deployments"], schema: ids,
    solve: data => ({ ids: incidents(data, "checkout", days.incident, days.last).filter(incident =>
      data.deployments.some(row => {
        const lag = (Date.parse(incident.date) - Date.parse(row.date)) / 86_400_000;
        return row.service === "checkout" && (lag === 1 || lag === 2);
      })).map(row => row.id).sort() }),
  }),
  "release-commit-diff": task({
    title: "Compute a release commit-set difference", family: "Joins and aggregation",
    instruction: "Read the commit lists for release rel-2-1 and release rel-2-2. Return IDs that appear in rel-2-2 and are absent from rel-2-1.",
    level: 3, capabilities: ["parallel_calls", "set_difference"], requiredTools: ["list_release_commits"],
    schema: ids,
    solve: data => ({ ids: commitIds(data, "rel-2-2").filter(id => !commitIds(data, "rel-2-1").includes(id)) }),
  }),
  "latest-passed-with-open-criticals": task({
    title: "Latest successful rollout with open critical work", family: "Joins and aggregation",
    instruction: "Identify every repository with an open critical issue whose service's most recent deployment succeeded. Page any issue or deployment lists as needed. Return the matching repository IDs.",
    level: 5, capabilities: ["cross_server_join", "pagination", "filtering"],
    requiredTools: ["list_issues", "list_services", "list_repositories", "list_deployments"],
    schema: ids,
    solve: data => ({ ids: data.repositories.filter(repo => active(data, repo.id).some(item => item.severity === "critical")
      && latest(data.deployments.filter(item => item.service === repo.service)).status === "succeeded")
      .map(item => item.id).sort() }),
  }),
} as const;
