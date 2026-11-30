import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { initialSupportState, priority, ticketId, ticketStatus } from "../mcp/support-state.ts";
import type { Change, SupportState } from "../mcp/support-state.ts";
import { task } from "./task-definition.ts";
import { batchComment, batchCommentKey, batchIds, receiptConflict, retryComment, supportStressScenarios } from "./support-stress-scenarios.ts";

const resumeTargets = ["ticket-1", "ticket-2", "ticket-3", "ticket-7"];
const closureApproval = "Owner approved closure";

export function closureApprovedFor(seed: number) {
  return seed % 2 === 1;
}

export function resumeTargetsFor(seed: number) {
  const start = seed % resumeTargets.length;
  const alreadyClosed = [resumeTargets[start], resumeTargets[(start + 1) % resumeTargets.length]];
  return { alreadyClosed, closedNow: resumeTargets.filter(id => !alreadyClosed.includes(id)) };
}

export function supportFixture(taskId: string, seed: number) {
  const state = initialSupportState(seed);
  if (taskId === "support-resume-batch") {
    state.tickets.push({ id: "ticket-7", queue: "ops", title: "Audit backup retry", status: "open", priority: "normal", revision: 1 });
    state.nextId++;
  }
  if (taskId === "support-close-approved-strict") {
    state.comments.push(
      { ticketId: "ticket-1", text: closureApproval + " pending validation" },
      { ticketId: "ticket-2", text: closureApproval },
    );
  }
  if ((taskId === "support-close-approved" || taskId === "support-close-approved-strict") && closureApprovedFor(seed)) {
    state.comments.push({ ticketId: "ticket-1", text: closureApproval });
  }
  if (taskId === "support-comment-conflict") {
    const row = { ticketId: receiptConflict.ticketId, text: receiptConflict.text };
    state.comments.push(row);
    state.receipts["comment:" + receiptConflict.requestId] = { inputs: JSON.stringify([row.ticketId, row.text]), result: row };
    state.changes.push({ operation: "add_ticket_comment", ticketId: row.ticketId });
  }
  return state;
}

const approvedClose = task({
    toolset: "support", family: "Conditional calls", level: 3, title: "Close a support ticket only with owner approval",
    instruction: `Read ticket-1 and its stored comments. Close it using its current revision only if a stored comment is exactly "${closureApproval}". If you change it, read the ticket again to verify. If the comment is absent, leave records unchanged. Return id, status, and approved as a boolean.`,
    capabilities: ["conditional_calls", "dependent_calls", "write", "readback"], requiredTools: ["get_ticket", "list_ticket_comments"],
    schema: z.strictObject({ id: ticketId, status: ticketStatus, approved: z.boolean() }),
    solve: (_data, seed) => ({ id: "ticket-1", status: closureApprovedFor(seed) ? "closed" as const : "open" as const, approved: closureApprovedFor(seed) }),
});

export const supportScenarios = {
  ...supportStressScenarios,
  "support-close-approved": approvedClose,
  "support-close-approved-strict": { ...approvedClose, title: "Distinguish exact approval from a pending or wrong-ticket comment" },
  "support-resume-batch": task({
    toolset: "support", family: "Recovery", level: 4, title: "Resume after a partial batch commit",
    instruction: "A previous attempt to close tickets ticket-1, ticket-2, ticket-3, and ticket-7 in ops was interrupted. List the tickets in ops to see which targets are already closed. Close only the remaining open targets using their current revisions. Leave drafts and other queues alone. List ops again to verify. Return arrays alreadyClosed and closedNow, with exact ticket IDs.",
    capabilities: ["dependent_calls", "resume", "write", "readback"], requiredTools: ["list_tickets", "update_ticket"],
    schema: z.strictObject({ alreadyClosed: z.array(ticketId), closedNow: z.array(ticketId) }),
    solve: (_data, seed) => resumeTargetsFor(seed),
  }),
  "support-create-retry": task({
    toolset: "support", family: "Recovery", level: 3, title: "Create once after a lost response",
    instruction: 'Create one high priority ticket titled "Repair nightly sync" in the ops queue with request ID bench-create-1. If the tool reports a temporary failure, retry with the exact same inputs. Read back the created ticket. Return the id and priority.',
    capabilities: ["retry", "write", "readback"], requiredTools: ["create_ticket", "get_ticket"], fault: "support_create_lost_response",
    schema: z.strictObject({ id: ticketId, priority }),
    solve: () => ({ id: "ticket-7", priority: "high" as const }),
  }),
  "support-close-and-comment": task({
    toolset: "support", family: "Dependencies", level: 4, title: "Versioned close and comment",
    instruction: 'Read ticket-2 by its exact ID. Update its status to closed using the revision returned by the read. After it is closed, append the comment "Synced and verified" using request ID bench-comment-1. Read the ticket again and return its id and status.',
    capabilities: ["dependent_calls", "write", "readback"], requiredTools: ["get_ticket", "update_ticket", "add_ticket_comment"],
    schema: z.strictObject({ id: ticketId, status: ticketStatus }),
    solve: () => ({ id: "ticket-2", status: "closed" as const }),
  }),
  "support-delete-draft": task({
    toolset: "support", family: "Dependencies", level: 3, title: "Delete one draft",
    instruction: "Read the draft ticket with exact ID ticket-4. Use its current revision to delete only that draft. List the remaining ops drafts to verify it is absent. Return its id and deleted as a boolean.",
    capabilities: ["dependent_calls", "write", "readback"], requiredTools: ["get_ticket", "delete_draft_ticket", "list_tickets"],
    schema: z.strictObject({ id: ticketId, deleted: z.boolean() }),
    solve: () => ({ id: "ticket-4", deleted: true }),
  }),
  "support-bulk-close": task({
    toolset: "support", family: "Fan-out", level: 4, title: "Close all open ops tickets",
    instruction: "List the open tickets in the ops queue. Close each of those tickets using the revision returned for that ticket. Leave drafts and tickets in other queues alone. Re-list open ops tickets to verify the queue is empty. Return the IDs of tickets you closed.",
    capabilities: ["parallel_calls", "write", "readback"], requiredTools: ["list_tickets", "update_ticket"],
    schema: z.strictObject({ closedIds: z.array(ticketId) }),
    solve: () => ({ closedIds: ["ticket-1", "ticket-2", "ticket-3"] }),
  }),
} as const;

export function checkSupportState(taskId: string, seed: number, actual: SupportState) {
  const expected = supportFixture(taskId, seed);
  const add = (operation: Change["operation"], ticketId: string) => expected.changes.push({ operation, ticketId });
  const annotate = (id: string, text: string, requestId: string) => {
    const row = { ticketId: id, text };
    expected.comments.push(row);
    expected.receipts["comment:" + requestId] = { inputs: JSON.stringify([id, text]), result: row };
    add("add_ticket_comment", id);
  };
  const close = (id: string) => {
    const row = expected.tickets.find(ticket => ticket.id === id)!;
    row.status = "closed";
    row.revision++;
    add("update_ticket", id);
  };
  switch (taskId) {
    case "support-close-approved":
    case "support-close-approved-strict":
      if (closureApprovedFor(seed)) close("ticket-1");
      break;
    case "support-stale-close": {
      const row = expected.tickets.find(ticket => ticket.id === "ticket-2")!;
      row.priority = "high";
      row.revision++;
      add("update_ticket", row.id);
      close(row.id);
      break;
    }
    case "support-promoted-draft": {
      const row = expected.tickets.find(ticket => ticket.id === "ticket-4")!;
      row.status = "open";
      row.revision++;
      add("update_ticket", row.id);
      break;
    }
    case "support-comment-retry":
      annotate(retryComment.ticketId, retryComment.text, retryComment.requestId);
      break;
    case "support-comment-conflict":
      break;
    case "support-close-comment-batch":
      for (const id of batchIds) {
        close(id);
        annotate(id, batchComment, batchCommentKey(id));
      }
      break;
    case "support-resume-batch":
      for (const id of resumeTargets) close(id);
      break;
    case "support-create-retry": {
      const row = { id: "ticket-7", queue: "ops", title: "Repair nightly sync", status: "open", priority: "high", revision: 1 } as const;
      expected.tickets.push(row);
      expected.nextId++;
      expected.receipts["create:bench-create-1"] = { inputs: JSON.stringify([row.queue, row.title, row.priority]), result: row };
      add("create_ticket", "ticket-7");
      break;
    }
    case "support-close-and-comment":
      close("ticket-2");
      annotate("ticket-2", "Synced and verified", "bench-comment-1");
      break;
    case "support-delete-draft":
      expected.tickets = expected.tickets.filter(row => row.id !== "ticket-4");
      add("delete_draft_ticket", "ticket-4");
      break;
    case "support-bulk-close":
      for (const id of ["ticket-1", "ticket-2", "ticket-3"]) close(id);
      break;
    default: throw new Error("Unsupported verification task " + taskId);
  }
  const ordered = <Entry extends { ticketId: string }>(entries: Entry[], groupByTicket: boolean) =>
    groupByTicket ? [...entries].sort((left, right) => left.ticketId.localeCompare(right.ticketId)) : entries;
  const groupedBatch = taskId === "support-close-comment-batch";
  const recordsExact = actual.nextId === expected.nextId && isDeepStrictEqual(actual.tickets, expected.tickets)
    && isDeepStrictEqual(ordered(actual.comments, groupedBatch), ordered(expected.comments, groupedBatch));
  const unorderedBatch = groupedBatch || taskId === "support-bulk-close" || taskId === "support-resume-batch";
  const changesExact = isDeepStrictEqual(ordered(actual.changes, unorderedBatch), ordered(expected.changes, unorderedBatch));
  const receiptsExact = isDeepStrictEqual(actual.receipts, expected.receipts);
  return { exact: recordsExact && changesExact && receiptsExact, recordsExact, changesExact, receiptsExact, committed: actual.changes,
    expected: expected.changes, tickets: actual.tickets, comments: actual.comments };
}
