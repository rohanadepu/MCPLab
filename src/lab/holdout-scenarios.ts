import { z } from "zod";
import { task } from "./task-definition.ts";

const incidents = ["inc-1-2", "inc-3-2", "inc-4-2"];
export const holdoutScenarios = {
  "holdout-release-identification": task({
    level: 1, family: "Lookup", title: "Current fulfillment release",
    instruction: "Find the latest release published for repo-4. Return its releaseId and version.",
    capabilities: ["lookup"], requiredTools: ["get_latest_release"],
    schema: z.strictObject({ releaseId: z.string(), version: z.string() }),
    solve: data => {
      const release = data.releases.filter(row => row.repositoryId === "repo-4")
        .reduce((left, right) => left.date > right.date ? left : right);
      return { releaseId: release.id, version: release.version };
    },
  }),
  "holdout-live-rollout": task({
    level: 2, family: "Ambiguous discovery", title: "Live deployment in a crowded catalog",
    instruction: "Use the live rollout records to look up the exact deployment ID dep-2-4. Report its service, date, and status.",
    capabilities: ["discovery"], requiredTools: ["get_deployment"],
    schema: z.strictObject({ service: z.string(), date: z.iso.date(), status: z.enum(["failed", "succeeded"]) }),
    solve: data => {
      const rollout = data.deployments.find(row => row.id === "dep-2-4")!;
      return { service: rollout.service, date: rollout.date, status: rollout.status as "failed" | "succeeded" };
    },
  }),
  "holdout-queue-delay-rollup": task({
    level: 4, family: "Payload pressure", title: "Queue-delay count across three incident logs",
    instruction: "For each incident inc-1-2, inc-3-2, and inc-4-2, read its diagnostic events. Count the events with signature queue_delay for each incident. Return counts keyed by exact incident ID.",
    capabilities: ["large_intermediate_results", "parallel_calls", "aggregation"], requiredTools: ["list_incident_events"],
    fixture: { payload: "verbose" },
    schema: z.strictObject({ counts: z.record(z.string(), z.number().int().nonnegative()) }),
    solve: data => ({ counts: Object.fromEntries(incidents.map(id =>
      [id, data.events.filter(event => event.incidentId === id && event.signature === "queue_delay").length])) }),
  }),
} as const;
