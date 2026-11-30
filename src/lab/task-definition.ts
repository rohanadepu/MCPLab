import type { z } from "zod";
import type { makeFixtures, FixtureProfile } from "../mcp/fixtures.ts";
import type { Fault, Toolset } from "../mcp/domain-tools.ts";

export type Fixtures = ReturnType<typeof makeFixtures>;

export function task<Shape extends z.ZodObject>(options: {
  toolset?: Toolset;
  title?: string;
  family?: string;
  instruction: string;
  level: number;
  capabilities: string[];
  requiredTools: string[];
  schema: Shape;
  solve: (data: Fixtures, seed: number) => z.output<Shape>;
  fault?: Fault;
  fixture?: FixtureProfile;
}) {
  return options;
}
