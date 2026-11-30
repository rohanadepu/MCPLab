export const datasetVersion = "delivery-observability-v1";
export const evaluationDate = "2026-11-29";

export function makeFixtures(seed: number) {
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
    version: `1.${version + 1}.0`,
    date: `2026-11-${22 + version * 3}`,
  })));
  const commits = releases.flatMap(release => [1, 2, 3].map(index => ({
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
    status: index === 2 || nextInt(3) === 0 ? "failed" : "succeeded",
  })));
  const incidents = services.flatMap((service, serviceIndex) => [23, 26, 29].map((day, index) => ({
    id: `inc-${serviceIndex + 1}-${index + 1}`, service,
    date: `2026-11-${day}`,
    title: ["Elevated downstream errors", "Request timeout spike", "Increased queue age"][index],
  })));
  const events = incidents.flatMap((incident, index) => Array.from({ length: 12 }, (_, eventIndex) => ({
    incidentId: incident.id,
    signature: eventIndex < 4 && index % 3 > 0 && index < 9
      ? "downstream_timeout"
      : ["request_aborted", "queue_delay", "upstream_reset"][nextInt(3)],
    message: `Diagnostic sample ${eventIndex + 1} collected for ${incident.service}. Trace ${nextInt(1_000_000)}.`,
  })));

  return { services, repositories, releases, commits, issues, deployments, incidents, events };
}
