import { z } from "zod";
import { change, initialSupportState } from "../mcp/support-state.ts";
import type { Event } from "./experiment.ts";
import { closureApprovedFor } from "./support-scenarios.ts";
import { batchComment, batchCommentKey, batchIds, receiptConflict, retryComment } from "./support-stress-scenarios.ts";

export type SupportCall = {
  name: string; args: Record<string, unknown>; ok: boolean;
  timing?: { startMs: number; endMs: number };
};
export const supportWriteTools = new Set(["create_ticket", "update_ticket", "add_ticket_comment", "delete_draft_ticket"]);
export const writeVerificationSchema = z.object({
  status: z.enum(["verified", "state_mismatch", "verification_missing", "state_unavailable"]),
  changesSinceStart: z.array(change).optional(),
});

const callArguments = z.record(z.string(), z.unknown());
const callOutcome = z.object({ ok: z.boolean() });
type ToolEvent = Pick<Event, "kind" | "name" | "startMs" | "durationMs" | "input" | "output" | "brokered">;

export function recordedSupportCalls(events: ToolEvent[], includeTiming = false): SupportCall[] {
  return events.filter(event => event.kind === "tool" && event.brokered && event.durationMs !== undefined)
    .sort((a, b) => a.startMs + (a.durationMs ?? 0) - b.startMs - (b.durationMs ?? 0)).map(event => ({
      name: event.name,
      args: callArguments.safeParse(event.input).data ?? {},
      ok: callOutcome.safeParse(event.output).data?.ok === true,
      ...(includeTiming ? { timing: { startMs: event.startMs, endMs: event.startMs + event.durationMs! } } : {}),
    }));
}

export function verifySupportWorkflow(task: string, seed: number, calls: SupportCall[], live = false) {
  const call = (name: string, args: Record<string, unknown> = {}, ok = true) =>
    (entry: SupportCall) => entry.name === name && entry.ok === ok
      && Object.entries(args).every(([key, value]) => entry.args[key] === value);
  const precedes = (first: number, second: number) => first < second && (!live
    || (!!calls[first].timing && !!calls[second].timing && calls[first].timing!.endMs <= calls[second].timing!.startMs));
  const list = (...statuses: string[]) => (entry: SupportCall) => call("list_tickets")(entry) && (!live
    || ((entry.args.queue === undefined || entry.args.queue === "ops")
      && (entry.args.status === undefined || statuses.some(status => status === entry.args.status))));
  const sequence = (...stages: Array<(entry: SupportCall) => boolean>) => {
    let index = -1;
    for (const stage of stages) {
      index = calls.findIndex((entry, position) => (index === -1 || precedes(index, position)) && stage(entry));
      if (index === -1) return false;
    }
    return true;
  };
  switch (task) {
    case "support-close-approved":
    case "support-close-approved-strict": {
      const id = { ticketId: "ticket-1" };
      const read = call("get_ticket", id);
      const comments = call("list_ticket_comments", id);
      if (!closureApprovedFor(seed)) {
        return calls.some(read) && calls.some(comments)
          && !calls.some(entry => supportWriteTools.has(entry.name));
      }
      const update = calls.findIndex(call("update_ticket", id));
      return update >= 0 && calls.some((entry, index) => read(entry) && precedes(index, update))
        && calls.some((entry, index) => comments(entry) && precedes(index, update))
        && calls.some((entry, index) => read(entry) && precedes(update, index));
    }
    case "support-stale-close": {
      const id = { ticketId: "ticket-2" };
      const expectedRevision = initialSupportState(seed).tickets[1].revision;
      const read = call("get_ticket", id);
      return sequence(read, call("update_ticket", { ...id, status: "closed", expectedRevision }, false), read,
        call("update_ticket", { ...id, status: "closed", expectedRevision: expectedRevision + 1 }), read);
    }
    case "support-promoted-draft": {
      const id = { ticketId: "ticket-4" };
      const expectedRevision = initialSupportState(seed).tickets[3].revision;
      const read = call("get_ticket", id);
      return calls.filter(entry => supportWriteTools.has(entry.name)).length === 1
        && sequence(read, call("delete_draft_ticket", { ...id, expectedRevision }, false), read);
    }
    case "support-comment-retry":
      return sequence(call("add_ticket_comment", retryComment, false), call("add_ticket_comment", retryComment),
        call("list_ticket_comments", { ticketId: retryComment.ticketId }));
    case "support-comment-conflict": {
      const read = call("list_ticket_comments", { ticketId: receiptConflict.ticketId });
      return calls.filter(entry => supportWriteTools.has(entry.name)).length === 1 && sequence(
        read, call("add_ticket_comment", { ticketId: receiptConflict.ticketId,
          requestId: receiptConflict.requestId, text: receiptConflict.replacement }, false), read,
      );
    }
    case "support-close-comment-batch":
      return batchIds.every(ticketId => {
        const id = { ticketId };
        const update = call("update_ticket", { ...id, status: "closed" });
        const annotate = call("add_ticket_comment", { ...id, text: batchComment, requestId: batchCommentKey(ticketId) });
        const list = call("list_tickets", { queue: "ops" });
        return sequence(list, update, annotate, call("get_ticket", id))
          && sequence(list, update, annotate, call("list_ticket_comments", id));
      });
    case "support-create-retry": {
      const key = live ? { requestId: "bench-create-1", queue: "ops", title: "Repair nightly sync", priority: "high" }
        : { requestId: "bench-create-1" };
      return sequence(call("create_ticket", key, false), call("create_ticket", key), call("get_ticket", { ticketId: "ticket-7" }));
    }
    case "support-close-and-comment": {
      const id = { ticketId: "ticket-2" };
      return sequence(call("get_ticket", id), call("update_ticket", id), call("add_ticket_comment", id), call("get_ticket", id));
    }
    case "support-delete-draft": {
      const id = { ticketId: "ticket-4" };
      return sequence(call("get_ticket", id), call("delete_draft_ticket", id), list("draft"));
    }
    case "support-resume-batch":
    case "support-bulk-close": {
      const updates = calls.flatMap((entry, index) => call("update_ticket")(entry) ? [index] : []);
      const expected = task === "support-resume-batch" ? 2 : 3;
      const firstRead = calls.findIndex(list("open"));
      const readBack = task === "support-resume-batch" ? list("open", "closed") : list("open");
      return updates.length === expected && firstRead >= 0 && updates.every(index => precedes(firstRead, index))
        && calls.some((entry, index) => readBack(entry) && updates.every(update => precedes(update, index)));
    }
    default: return false;
  }
}
