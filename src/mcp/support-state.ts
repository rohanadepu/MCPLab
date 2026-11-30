import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { z } from "zod";

export const ticketId = z.string().regex(/^ticket-[1-9][0-9]*$/).describe("Exact ticket ID");
export const queue = z.enum(["ops", "quality"]);
export const priority = z.enum(["low", "normal", "high"]);
export const ticketStatus = z.enum(["draft", "open", "closed"]);
export const ticket = z.object({
  id: ticketId, queue, title: z.string(), status: ticketStatus, priority, revision: z.number().int().positive(),
});
export const comment = z.object({ ticketId, text: z.string() });
export const change = z.object({
  operation: z.enum(["create_ticket", "update_ticket", "add_ticket_comment", "delete_draft_ticket"]),
  ticketId,
});
const stateSchema = z.object({
  tickets: z.array(ticket), comments: z.array(comment), changes: z.array(change), nextId: z.number().int(),
  receipts: z.record(z.string(), z.object({ inputs: z.string(), result: z.record(z.string(), z.unknown()) })),
});
export type SupportState = z.infer<typeof stateSchema>;
export type Change = z.infer<typeof change>;

export function initialSupportState(seed: number): SupportState {
  return {
    tickets: [
      ["ops", "Nightly sync alert", "open", "normal"], ["ops", "Investigate queue delay", "open", "low"],
      ["ops", "Report webhook delay", "open", "normal"], ["ops", "Retired export draft", "draft", "normal"],
      ["quality", "Test plan draft", "draft", "normal"], ["quality", "Verify metrics", "open", "high"],
    ].map(([queueName, title, status, rank], index) => ticket.parse({
      id: "ticket-" + (index + 1), queue: queueName, title, status, priority: rank, revision: 1 + (seed + index) % 3,
    })),
    comments: [], changes: [], nextId: 7, receipts: {},
  };
}

export function readSupportState(file: string): SupportState {
  return stateSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function persistSupportState(file: string, state: SupportState) {
  writeFileSync(file + ".tmp", JSON.stringify(state) + "\n");
  renameSync(file + ".tmp", file);
}
