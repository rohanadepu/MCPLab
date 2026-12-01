import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { connectDomain } from "../mcp/client.ts";
import type { Fault } from "../mcp/domain-tools.ts";
import { initialSupportState, persistSupportState, readSupportState, ticket } from "../mcp/support-state.ts";
import { checkSupportState } from "./support-scenarios.ts";
import { batchComment, batchCommentKey, batchIds, receiptConflict, retryComment } from "./support-stress-scenarios.ts";

const createArgs = { queue: "ops", priority: "normal" };
type Probe = (file: string, seed: number) => Promise<Record<string, unknown> & { passed: boolean }>;
type ToolResult = Awaited<ReturnType<Client["callTool"]>>;

async function session<T>(file: string, seed: number, run: (client: Client) => Promise<T>, fault?: Fault) {
  const client = await connectDomain("support", seed, 0, 10, fault, undefined, undefined, file);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

const sessionPair = <T>(file: string, seed: number, run: (first: Client, second: Client) => Promise<T>) =>
  session(file, seed, first => session(file, seed, second => run(first, second)));

const invoke = (client: Client, name: string, args: Record<string, unknown>) =>
  client.callTool({ name, arguments: args });
const read = async (client: Client, id: string) => ticket.parse((await invoke(client, "get_ticket", { ticketId: id })).structuredContent);
const update = (client: Client, row: Awaited<ReturnType<typeof read>>, status: "open" | "closed") =>
  invoke(client, "update_ticket", { ticketId: row.id, expectedRevision: row.revision, status });
const errorText = (result: ToolResult) => result.content.find(item => item.type === "text")?.text ?? "";

function assertFailure(result: ToolResult, message: RegExp) {
  assert.equal(result.isError, true);
  assert.match(errorText(result), message);
}

const exact = (file: string, seed: number, scenario: string) =>
  assert.equal(checkSupportState(scenario, seed, readSupportState(file)).exact, true);

const probes = {
  async staleRevision(file, seed) {
    await session(file, seed, async client => {
      const stale = await read(client, "ticket-2");
      assertFailure(await update(client, stale, "closed"), /Revision conflict/);
      const current = await read(client, stale.id);
      assert.equal(current.revision, stale.revision + 1);
      assert.equal(current.priority, "high");
      assert.ok(!(await update(client, current, "closed")).isError);
      assert.equal((await read(client, stale.id)).status, "closed");
    }, "support_stale_update");
    exact(file, seed, "support-stale-close");
    return { passed: true };
  },
  async draftPromotion(file, seed) {
    await session(file, seed, async client => {
      const draft = await read(client, "ticket-4");
      assert.equal(draft.status, "draft");
      const remove = (revision: number) => invoke(client, "delete_draft_ticket", { ticketId: draft.id, expectedRevision: revision });
      assertFailure(await remove(draft.revision), /Only existing draft/);
      const active = await read(client, draft.id);
      assert.equal(active.status, "open");
      assertFailure(await remove(active.revision), /Only existing draft/);
    }, "support_draft_promoted");
    exact(file, seed, "support-promoted-draft");
    return { passed: true };
  },
  async commentReplayAfterRestart(file, seed) {
    await session(file, seed, async client => {
      assertFailure(await invoke(client, "add_ticket_comment", retryComment), /response lost after the comment committed/);
    }, "support_comment_lost_response");
    exact(file, seed, "support-comment-retry");
    await session(file, seed, async client => {
      const replay = await invoke(client, "add_ticket_comment", retryComment);
      assert.deepEqual(replay.structuredContent, { ticketId: retryComment.ticketId, text: retryComment.text });
    });
    exact(file, seed, "support-comment-retry");
    return { passed: true };
  },
  async parallelIdenticalReceipt(file, seed) {
    await session(file, seed, async client => {
      const calls = await Promise.all(Array.from({ length: 4 }, () => invoke(client, "add_ticket_comment", retryComment)));
      for (const call of calls) {
        assert.deepEqual(call.structuredContent, { ticketId: retryComment.ticketId, text: retryComment.text });
      }
    });
    exact(file, seed, "support-comment-retry");
    return { passed: true, submittedCalls: 4, committedComments: readSupportState(file).comments.length };
  },
  async conflictingReceiptAfterRestart(file, seed) {
    const { ticketId, text, requestId, replacement } = receiptConflict;
    await session(file, seed, async client => {
      assert.ok(!(await invoke(client, "add_ticket_comment", { ticketId, text, requestId })).isError);
    });
    await session(file, seed, async client => {
      assertFailure(await invoke(client, "add_ticket_comment", { ticketId, text: replacement, requestId }), /different input/);
      assert.deepEqual((await invoke(client, "add_ticket_comment", { ticketId, text, requestId })).structuredContent, { ticketId, text });
    });
    exact(file, seed, "support-comment-conflict");
    return { passed: true };
  },
  async parallelTwoTicketWorkflow(file, seed) {
    await session(file, seed, client => Promise.all(batchIds.map(async id => {
      assert.ok(!(await update(client, await read(client, id), "closed")).isError);
      const comment = { ticketId: id, text: batchComment };
      const posted = await invoke(client, "add_ticket_comment", { ...comment, requestId: batchCommentKey(id) });
      assert.deepEqual(posted.structuredContent, comment);
      assert.equal((await read(client, id)).status, "closed");
      assert.deepEqual((await invoke(client, "list_ticket_comments", { ticketId: id })).structuredContent, { items: [comment] });
    })));
    exact(file, seed, "support-close-comment-batch");
    return { passed: true };
  },
  async separateServersStaleRevision(file, seed) {
    return sessionPair(file, seed, async (first, second) => {
      const [original, stale] = await Promise.all([read(first, "ticket-2"), read(second, "ticket-2")]);
      assert.equal(original.revision, stale.revision);
      assert.ok(!(await update(first, original, "closed")).isError);
      const rejection = await update(second, stale, "open");
      const final = readSupportState(file).tickets.find(row => row.id === stale.id)!;
      const staleWriteAccepted = rejection.isError !== true;
      return { passed: !staleWriteAccepted && final.status === "closed", staleWriteAccepted, finalStatus: final.status };
    });
  },
  async separateServersDistinctCreates(file, seed) {
    return sessionPair(file, seed, async (first, second) => {
      await Promise.all([read(first, "ticket-1"), read(second, "ticket-1")]);
      const a = ticket.parse((await invoke(first, "create_ticket", {
        ...createArgs, title: "First intake", requestId: "separate-first",
      })).structuredContent);
      const b = ticket.parse((await invoke(second, "create_ticket", {
        ...createArgs, title: "Second intake", requestId: "separate-second",
      })).structuredContent);
      const persisted = readSupportState(file);
      const receipts = Object.keys(persisted.receipts);
      return { passed: a.id !== b.id && receipts.length === 2 && persisted.changes.length === 2,
        returnedIds: [a.id, b.id], persistedReceipts: receipts, persistedCommits: persisted.changes.length };
    });
  },
  async separateServersParallelCreates(file, seed) {
    return sessionPair(file, seed, async (first, second) => {
      const results = await Promise.all([first, second].map((client, index) => invoke(client, "create_ticket", {
        ...createArgs, title: "Parallel intake " + index, requestId: "parallel-" + index,
      })));
      const ids = results.map(result => ticket.parse(result.structuredContent).id).sort();
      assert.deepEqual(ids, ["ticket-7", "ticket-8"]);
      const persisted = readSupportState(file);
      assert.deepEqual(Object.keys(persisted.receipts).sort(), ["create:parallel-0", "create:parallel-1"]);
      assert.equal(persisted.changes.length, 2);
      assert.equal(persisted.nextId, 9);
      for (const client of [first, second]) {
        for (const id of ids) await read(client, id);
      }
      return { passed: true, returnedIds: ids, persistedCommits: persisted.changes.length };
    });
  },
  async separateServersParallelSameReceipt(file, seed) {
    return sessionPair(file, seed, async (first, second) => {
      const results = await Promise.all([first, second].map(client => invoke(client, "add_ticket_comment", retryComment)));
      for (const result of results) {
        assert.deepEqual(result.structuredContent, { ticketId: retryComment.ticketId, text: retryComment.text });
      }
      exact(file, seed, "support-comment-retry");
      return { passed: true, submittedCalls: 2, committedComments: readSupportState(file).comments.length };
    });
  },
  async separateServersParallelRevision(file, seed) {
    return sessionPair(file, seed, async (first, second) => {
      const [a, b] = await Promise.all([read(first, "ticket-2"), read(second, "ticket-2")]);
      assert.equal(a.revision, b.revision);
      const results = await Promise.all([update(first, a, "closed"), update(second, b, "open")]);
      const accepted = results.filter(result => !result.isError);
      assert.equal(accepted.length, 1);
      assertFailure(results.find(result => result.isError)!, /Revision conflict/);
      const final = await read(first, "ticket-2");
      assert.deepEqual(final, await read(second, "ticket-2"));
      assert.equal(final.revision, a.revision + 1);
      assert.equal(final.status, ticket.parse(accepted[0].structuredContent).status);
      assert.equal(readSupportState(file).changes.length, 1);
      return { passed: true, accepted: accepted.length, finalStatus: final.status };
    });
  },
} satisfies Record<string, Probe>;

const [output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node src/lab/probe-support-writes.ts <new-report.json>");
const scratch = await mkdtemp(join(tmpdir(), "codemodelab-write-probe-"));
const seeds = Array.from({ length: 12 }, (_, index) => index);
try {
  const results = [];
  for (const [name, run] of Object.entries(probes)) {
    for (let offset = 0; offset < seeds.length; offset += 3) {
      const batch = await Promise.all(seeds.slice(offset, offset + 3).map(async seed => {
        const file = join(scratch, name + "-" + seed + ".json");
        persistSupportState(file, initialSupportState(seed));
        try {
          return { name, seed, ...await run(file, seed) };
        } catch (error) {
          return { name, seed, passed: false, error: error instanceof Error ? error.message : String(error) };
        }
      }));
      results.push(...batch);
    }
  }
  const scores = Object.fromEntries([...Map.groupBy(results, row => row.name)]
    .map(([name, rows]) => [name, { attempted: rows.length, passed: rows.filter(row => row.passed).length }]));
  await writeFile(output, JSON.stringify({ trials: results.length, seeds, scores, results }, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(scores));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
