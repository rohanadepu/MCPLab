import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { makeFixtures } from "../mcp/fixtures.ts";

type Fixtures = ReturnType<typeof makeFixtures>;

function task<Shape extends z.ZodObject>(
  instruction: string, level: number, schema: Shape, solve: (data: Fixtures) => z.output<Shape>,
) {
  return { instruction, level, schema, solve };
}

const deploymentStatus = z.enum(["failed", "succeeded"]);

export const tasks = {
  "deployment-status": task(
    "Find the status of deployment dep-1-3. Report its status.",
    1,
    z.strictObject({ status: deploymentStatus }),
    data => ({ status: deploymentStatus.parse(data.deployments.find(item => item.id === "dep-1-3")?.status) }),
  ),
  "release-commits": task(
    "Find the latest release for repository repo-1. Report its version and all associated commit IDs.",
    2,
    z.strictObject({
      version: z.string(),
      commitIds: z.array(z.string()).describe("Associated commit IDs, in any order"),
    }),
    data => {
      const latest = data.releases.filter(item => item.repositoryId === "repo-1")
        .sort((a, b) => b.date.localeCompare(a.date))[0];
      return {
        version: latest.version,
        commitIds: data.commits.filter(item => item.releaseId === latest.id).map(item => item.id).sort(),
      };
    },
  ),
} as const;

export type TaskId = keyof typeof tasks;

export function evaluate(taskId: TaskId, seed: number, submitted: unknown) {
  const selected = tasks[taskId];
  const expected = selected.solve(makeFixtures(seed));
  const parsed = selected.schema.safeParse(submitted);
  if (!parsed.success) return { expected, formatValid: false, exact: false, partial: 0 };
  const answer = parsed.data;
  if ("commitIds" in answer) answer.commitIds.sort();
  const fields = Object.entries(expected);
  const matches = fields.filter(([key, expectedValue]) =>
    isDeepStrictEqual(Reflect.get(answer, key), expectedValue)).length;
  return {
    expected, formatValid: true, exact: matches === fields.length, partial: matches / fields.length,
  };
}
