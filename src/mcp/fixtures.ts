import { makeAnalyticsFixtures, makeCommerceFixtures } from "./business-fixtures.ts";

export const datasetVersion = "delivery-observability-commerce-analytics-v4";
export const evaluationDate = "2026-11-29";

export const payloadProfiles = ["standard", "compact", "verbose"] as const;
export type FixtureProfile = { payload?: typeof payloadProfiles[number]; pageCap?: number };

const diagnosticDetails = [
  "A worker recorded the measured queue delay before dispatch and the deadline assigned to the operation.",
  "The telemetry exporter stored request dimensions for the service and redacted identifying information.",
  "The load balancer recorded the route selected from its active upstream pool and retained its timing.",
  "The collector confirmed the sampling interval and recorded the aggregation bucket for later comparison.",
  "Service ownership and release metadata were joined from the synthetic operational registry.",
  "The monitoring pipeline assigned the event to its ingest shard using the incident's stable key.",
  "The trace contains the duration of each cleanup and response stage after the upstream request returned.",
  "The collector persisted the regional service health observation alongside the associated trace record.",
  "The aggregation job confirmed the event ordering using the monotonic clock recorded at the source.",
  "Operations retained this record with its measurement window and the reporting interval for the service.",
];

export function makeFixtures(seed: number, profile: FixtureProfile = {}) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) {
    throw new Error("Seed must be an unsigned 32-bit integer");
  }

  let state = seed;
  function nextInt(max: number) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * max);
  }

  const services = ["checkout", "catalog", "identity", "fulfillment"];
  const repositories = services.map((service, index) => ({
    id: `repo-${index + 1}`, name: `${service}-service`, service,
  }));
  const releases = repositories.flatMap((repo, index) => [0, 1].map(version => ({
    id: `rel-${index + 1}-${version + 1}`,
    repositoryId: repo.id,
    version: `1.${version + 1}.${version ? seed % 9 : 0}`,
    date: `2026-11-${22 + version * 3}`,
  })));
  const commits = releases.flatMap(release => (seed % 2 ? [1, 2, 3] : [1, 2]).map(index => ({
    id: `${release.id}-c${index}`,
    releaseId: release.id,
    title: ["Update request validation", "Improve runtime metrics", "Adjust retry settings"][index - 1],
  })));
  const issues = repositories.flatMap((repo, repoIndex) => [0, 1, 2, 3].map(index => ({
    id: `issue-${repoIndex + 1}-${index + 1}`, repositoryId: repo.id,
    severity: index === 0 || nextInt(3) === 0 ? "critical" : "normal",
    status: index === 0 && repoIndex < 3 || nextInt(2) === 0 ? "open" : "closed",
    title: ["Latency regression", "Improve error message", "Retry state mismatch", "Refresh documentation"][index],
  })));
  const deployments = services.flatMap((service, serviceIndex) => [20, 23, 25, 27, 28].map((day, index) => ({
    id: `dep-${serviceIndex + 1}-${index + 1}`, service,
    date: `2026-11-${day}`,
    status: index === 2
      ? serviceIndex > 0 || seed % 2 === 1 ? "failed" : "succeeded"
      : (serviceIndex === 0 && index === 3 && seed % 2 === 0) || nextInt(3) === 0 ? "failed" : "succeeded",
  })));
  const incidents = services.flatMap((service, serviceIndex) => {
    const dates = [23, 26, 29];
    if (serviceIndex === seed % services.length) dates.push(24);
    return dates.map((day, index) => ({
      id: `inc-${serviceIndex + 1}-${index + 1}`, service,
      date: `2026-11-${day}`,
      title: ["Elevated downstream errors", "Request timeout spike", "Increased queue age", "Worker restart"][index],
    }));
  });
  const events = incidents.flatMap(incident => {
    const relevantDate = incident.date >= "2026-11-26";
    const recurringTimeout = incident.service === "checkout"
      || (incident.service === "catalog" && seed % 2 === 1)
      || (incident.service === "identity" && seed % 3 === 1);
    return Array.from({ length: relevantDate ? 24 : 8 }, (_, eventIndex) => {
      const signature = eventIndex < 4 && relevantDate && recurringTimeout
        ? "downstream_timeout"
        : ["request_aborted", "queue_delay", "upstream_reset"][nextInt(3)];
      const sample = `Diagnostic sample ${eventIndex + 1} for ${incident.service}. Trace ${nextInt(1_000_000)}. `;
      const basic = "The service recorded the request duration, queue depth, upstream response state, and worker health at collection time. "
        + "The collector sampled the request path and confirmed that the event could be correlated with release and deployment logs.";
      const verbose = profile.payload === "verbose"
        ? diagnosticDetails.map((detail, i) => ` Segment ${eventIndex + 1}.${i + 1} (${incident.service}). ${detail}`).join("") : "";
      const message = profile.payload === "compact" ? sample.trim() : sample + basic + verbose;
      return { incidentId: incident.id, signature, message };
    });
  });

  return {
    services, repositories, releases, commits, issues, deployments, incidents, events,
    commerce: makeCommerceFixtures(seed),
    analytics: makeAnalyticsFixtures(seed, profile.payload === "verbose"),
  };
}
