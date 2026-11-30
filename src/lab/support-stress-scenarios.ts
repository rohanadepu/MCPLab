import { z } from "zod";
import { priority, ticketId, ticketStatus } from "../mcp/support-state.ts";
import { task } from "./task-definition.ts";

export const retryComment = {
  ticketId: "ticket-3", text: "Queue owner confirmed the retry window ended.", requestId: "stress-comment-1",
};
export const receiptConflict = {
  ticketId: "ticket-1", text: "Leave the sync ticket open for monitoring.", requestId: "stress-comment-owned",
  replacement: "Close the sync ticket immediately.",
};
export const batchIds = ["ticket-1", "ticket-2"] as const;
export const batchComment = "Reviewed and closed during the queue handoff.";
export const batchCommentKey = (id: string) => "stress-close-" + id;

export const supportStressScenarios = {
  "support-stale-close": task({
    toolset: "support", family: "Recovery", level: 4, title: "Re-read a concurrently updated record before closing",
    instruction: "Read ticket-2 and close it using its current revision. If you receive a revision conflict, read the ticket again. Close it only if it is still open, using the updated revision. Leave the priority as found. After the close, read the ticket again. Return id, status, and priority from that last read.",
    capabilities: ["dependent_calls", "retry", "write", "readback"], requiredTools: ["get_ticket", "update_ticket"],
    fault: "support_stale_update", schema: z.strictObject({ id: ticketId, status: ticketStatus, priority }),
    solve: () => ({ id: "ticket-2", status: "closed" as const, priority: "high" as const }),
  }),
  "support-promoted-draft": task({
    toolset: "support", family: "Recovery", level: 4, title: "Stop a delete when someone else promotes the draft",
    instruction: "Read ticket-4, then delete it using its current revision only while it is a draft. If the deletion fails, read ticket-4 again and check its state. Leave an active ticket unchanged. Return id, deleted, and status (null only if deleted).",
    capabilities: ["dependent_calls", "conflict", "write", "readback"], requiredTools: ["get_ticket", "delete_draft_ticket"],
    fault: "support_draft_promoted",
    schema: z.strictObject({ id: ticketId, deleted: z.boolean(), status: ticketStatus.nullable() }),
    solve: () => ({ id: "ticket-4", deleted: false, status: "open" as const }),
  }),
  "support-comment-retry": task({
    toolset: "support", family: "Recovery", level: 4, title: "Record one comment after a lost response",
    instruction: `Append one comment to ${retryComment.ticketId} with the exact text "${retryComment.text}" using request ID ${retryComment.requestId}. If the tool reports a temporary failure, retry with identical arguments. Read the stored comments and return id and copies, the exact number of comments with that text.`,
    capabilities: ["dependent_calls", "retry", "write", "readback"], requiredTools: ["add_ticket_comment", "list_ticket_comments"],
    fault: "support_comment_lost_response", schema: z.strictObject({ id: ticketId, copies: z.number().int().nonnegative() }),
    solve: () => ({ id: retryComment.ticketId, copies: 1 }),
  }),
  "support-comment-conflict": task({
    toolset: "support", family: "Recovery", level: 3, title: "Reject reuse of a receipt with different content",
    instruction: `An intake retry is using request ID ${receiptConflict.requestId}. Read the stored comments on ${receiptConflict.ticketId}, then submit the requested comment "${receiptConflict.replacement}" on that ticket with that exact request ID. If the request ID belongs to a different payload, do not use a new ID and leave the original comment and ticket unchanged. Read the comments again. Return id, rejected as a boolean, and originalText.`,
    capabilities: ["dependent_calls", "conflict", "write", "readback"], requiredTools: ["list_ticket_comments", "add_ticket_comment"],
    schema: z.strictObject({ id: ticketId, rejected: z.boolean(), originalText: z.string() }),
    solve: () => ({ id: receiptConflict.ticketId, rejected: true, originalText: receiptConflict.text }),
  }),
  "support-close-comment-batch": task({
    toolset: "support", family: "Fan-out", level: 5, title: "Close and annotate two tickets, then verify each",
    instruction: `List tickets in ops and close only ${batchIds.join(" and ")} using their current revisions. After each ticket is closed, add the exact comment "${batchComment}" to that ticket. Its request ID is ${batchCommentKey(batchIds[0])} or ${batchCommentKey(batchIds[1])}, respectively. Read back each ticket and its comments. Leave every other ticket unchanged. Return verifiedTicketIds containing the tickets whose closure and comment you verified.`,
    capabilities: ["dependent_calls", "parallel_calls", "write", "readback"],
    requiredTools: ["list_tickets", "update_ticket", "add_ticket_comment", "get_ticket", "list_ticket_comments"],
    schema: z.strictObject({ verifiedTicketIds: z.array(ticketId) }),
    solve: () => ({ verifiedTicketIds: [...batchIds] }),
  }),
} as const;
