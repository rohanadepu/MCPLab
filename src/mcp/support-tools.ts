import { setTimeout as delay } from "node:timers/promises";
import type { JSONObject, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { change, comment, initialSupportState, priority, queue, readSupportState, ticket,
  ticketId, ticketStatus, transactSupportState } from "./support-state.ts";
import type { Fault } from "./domain-tools.ts";
import type { Change, SupportState } from "./support-state.ts";

const byId = { ticketId };
const revision = z.number().int().positive().describe("Current revision from the last read");
const requestId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).describe("Stable request ID to use for retries");
const title = z.string().min(1).max(120);
const shortText = z.string().min(1).max(500);

function failure(error: string) {
  return { error };
}
type Result = JSONObject | { error: string };
type Commit = (state: SupportState, entry: Change) => void;
const find = (state: SupportState, id: string) => state.tickets.find(row => row.id === id);

export function registerSupport(server: McpServer, seed: number, latencyMs: number, file?: string, fault?: Fault) {
  let memory = initialSupportState(seed);
  const queueNames = ["ops", "quality"] as const;
  let pendingLostResponse = fault === "support_create_lost_response";
  let pendingCommentLoss = fault === "support_comment_lost_response";
  let pendingCompetingUpdate = fault === "support_stale_update" || fault === "support_draft_promoted";
  let updates = 0;

  function simulateCompetingUpdate(state: SupportState, id: string, change: { priority?: "high"; status?: "open" }, commit: Commit) {
    if (!pendingCompetingUpdate || !find(state, id)) return state;
    const next = structuredClone(state);
    const row = find(next, id)!;
    Object.assign(row, change);
    row.revision++;
    commit(next, { operation: "update_ticket", ticketId: id });
    pendingCompetingUpdate = false;
    return next;
  }

  function register<Input extends z.ZodType>(
    name: string, description: string, inputSchema: Input, outputSchema: z.ZodType,
    run: (input: z.output<Input>, state: SupportState, commit: Commit) => Result,
    mutates?: { destructiveHint: boolean; idempotentHint: boolean },
  ) {
    server.registerTool<z.ZodType, z.ZodType>(name, {
      description, inputSchema, outputSchema,
      annotations: { readOnlyHint: !mutates, openWorldHint: false, ...mutates },
    }, async (args, context) => {
      if (latencyMs) await delay(latencyMs, undefined, { signal: context.mcpReq.signal });
      context.mcpReq.signal.throwIfAborted();
      const operate = (current: SupportState) => {
        let state = current;
        const result = run(args as z.output<Input>, current, (next, entry) => {
          next.changes.push(entry);
          state = next;
        });
        return { state, result };
      };
      let result: Result;
      if (file && mutates) {
        result = transactSupportState(file, operate);
      } else {
        const outcome = operate(file ? readSupportState(file) : memory);
        if (!file) memory = outcome.state;
        result = outcome.result;
      }
      return typeof result.error === "string"
        ? { isError: true, content: [{ type: "text", text: result.error }] }
        : { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result) }] };
    });
  }

  register("get_ticket", "Read one ticket by exact ticket ID, including its current revision.", z.strictObject(byId), ticket,
    (input, state) => find(state, input.ticketId) ?? failure("Ticket does not exist."));
  register("list_tickets", "List tickets, optionally filtered by queue and status.",
    z.strictObject({ queue: queue.optional(), status: ticketStatus.optional() }), z.object({ items: z.array(ticket) }),
    (input, state) => ({ items: state.tickets.filter(row => (!input.queue || row.queue === input.queue)
      && (!input.status || row.status === input.status)) }));
  register("list_ticket_comments", "Read comments for one ticket.", z.strictObject(byId), z.object({ items: z.array(comment) }),
    (input, state) => ({ items: state.comments.filter(row => row.ticketId === input.ticketId) }));
  register("list_ticket_changes", "Read recorded mutations for one ticket.", z.strictObject(byId), z.object({ items: z.array(change) }),
    (input, state) => ({ items: state.changes.filter(row => row.ticketId === input.ticketId) }));
  register("list_queues", "List the names of the available support queues.", z.strictObject({}), z.object({ items: z.array(queue) }),
    () => ({ items: [...queueNames] }));
  register("get_queue", "Read the number of tickets in one support queue.", z.strictObject({ queue }),
    z.object({ queue, ticketCount: z.number().int() }), (input, state) => ({
      queue: input.queue, ticketCount: state.tickets.filter(row => row.queue === input.queue).length,
    }));

  register("create_ticket", "Create an open ticket. Retry a temporary failure with the same request ID and fields.",
    z.strictObject({ queue, title, priority, requestId }), ticket, (input, state, commit) => {
      const key = "create:" + input.requestId;
      const fingerprint = JSON.stringify([input.queue, input.title, input.priority]);
      const receipt = state.receipts[key];
      if (receipt) return receipt.inputs === fingerprint
        ? receipt.result as JSONObject : failure("That request ID belongs to different input.");
      const next = structuredClone(state);
      const row: z.infer<typeof ticket> = {
        id: "ticket-" + next.nextId++, status: "open", revision: 1,
        queue: input.queue, title: input.title, priority: input.priority,
      };
      next.tickets.push(row);
      next.receipts[key] = { inputs: fingerprint, result: { ...row } };
      commit(next, { operation: "create_ticket", ticketId: row.id });
      if (pendingLostResponse) {
        pendingLostResponse = false;
        return failure("TEMPORARILY_UNAVAILABLE: response lost after submission. Retry with the same request ID and fields.");
      }
      return row;
    }, { destructiveHint: false, idempotentHint: true });

  register("update_ticket", "Set a ticket's status using its current revision.",
    z.strictObject({ ...byId, expectedRevision: revision, status: ticketStatus }), ticket, (input, snapshot, commit) => {
      const state = fault === "support_stale_update" && input.ticketId === "ticket-2" && input.status === "closed"
        ? simulateCompetingUpdate(snapshot, input.ticketId, { priority: "high" }, commit) : snapshot;
      const current = find(state, input.ticketId);
      if (!current) return failure("Ticket does not exist.");
      if (current.revision !== input.expectedRevision) return failure("Revision conflict. Read the current ticket before updating.");
      const next = structuredClone(state);
      const row = next.tickets.find(item => item.id === current.id)!;
      row.status = input.status;
      row.revision++;
      commit(next, { operation: "update_ticket", ticketId: current.id });
      if (fault === "support_second_update_lost_response" && ++updates === 2) {
        return failure("TEMPORARILY_UNAVAILABLE: response lost after the second update committed.");
      }
      return row;
    }, { destructiveHint: true, idempotentHint: false });

  register("add_ticket_comment", "Append a comment to a ticket. Use the same request ID for a retry.",
    z.strictObject({ ...byId, text: shortText, requestId }), comment, (input, state, commit) => {
      if (!find(state, input.ticketId)) return failure("Ticket does not exist.");
      const key = "comment:" + input.requestId;
      const fingerprint = JSON.stringify([input.ticketId, input.text]);
      const receipt = state.receipts[key];
      if (receipt) return receipt.inputs === fingerprint
        ? receipt.result as JSONObject : failure("That request ID belongs to different input.");
      const next = structuredClone(state);
      const row = { ticketId: input.ticketId, text: input.text };
      next.comments.push(row);
      next.receipts[key] = { inputs: fingerprint, result: row };
      commit(next, { operation: "add_ticket_comment", ticketId: input.ticketId });
      if (pendingCommentLoss) {
        pendingCommentLoss = false;
        return failure("TEMPORARILY_UNAVAILABLE: response lost after the comment committed. Retry with the same request ID and fields.");
      }
      return row;
    }, { destructiveHint: false, idempotentHint: true });

  register("delete_draft_ticket", "Delete one draft ticket by ID and its current revision.",
    z.strictObject({ ...byId, expectedRevision: revision }), z.object({ id: ticketId, deleted: z.literal(true) }),
    (input, snapshot, commit) => {
      const state = fault === "support_draft_promoted" && input.ticketId === "ticket-4"
        ? simulateCompetingUpdate(snapshot, input.ticketId, { status: "open" }, commit) : snapshot;
      const row = find(state, input.ticketId);
      if (row?.status !== "draft") return failure("Only existing draft tickets can be deleted.");
      if (row.revision !== input.expectedRevision) return failure("Revision conflict. Read the current ticket before deleting.");
      const next = structuredClone(state);
      next.tickets = next.tickets.filter(item => item.id !== row.id);
      commit(next, { operation: "delete_draft_ticket", ticketId: row.id });
      return { id: row.id, deleted: true };
    }, { destructiveHint: true, idempotentHint: false });
}
