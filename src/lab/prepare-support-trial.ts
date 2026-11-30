import { connectDomain } from "../mcp/client.ts";
import { persistSupportState, readSupportState, ticket } from "../mcp/support-state.ts";
import { resumeTargetsFor, supportFixture } from "./support-scenarios.ts";

export async function prepareSupportTrial(file: string, taskId: string, seed: number) {
  persistSupportState(file, supportFixture(taskId, seed));
  if (taskId !== "support-resume-batch") return undefined;

  const signal = AbortSignal.timeout(15_000);
  const client = await connectDomain("support", seed, 0, 10, "support_second_update_lost_response", signal, undefined, file);
  const { alreadyClosed } = resumeTargetsFor(seed);
  const calls = [];
  try {
    for (const [index, ticketId] of alreadyClosed.entries()) {
      const get = await client.callTool({ name: "get_ticket", arguments: { ticketId } }, { signal });
      const current = ticket.parse(get.structuredContent);
      const args = { ticketId, status: "closed", expectedRevision: current.revision };
      const output = await client.callTool({ name: "update_ticket", arguments: args }, { signal });
      const detail = output.content.find(item => item.type === "text")?.text;
      if (index === 0 ? output.isError || ticket.parse(output.structuredContent).status !== "closed"
        : !output.isError || !detail?.includes("response lost after the second update committed")) {
        throw new Error("The interruption did not happen just after the second commit");
      }
      calls.push({ arguments: args, succeeded: !output.isError, detail: output.isError ? detail : undefined });
    }
  } finally {
    await client.close();
  }
  const state = readSupportState(file);
  if (state.changes.length !== 2 || !alreadyClosed.every(id => state.tickets.find(row => row.id === id)?.status === "closed")) {
    throw new Error("The interrupted state must contain both committed changes");
  }
  return { calls, committedBeforeRestart: state.changes };
}
