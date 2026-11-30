import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { connectDomain } from "../src/mcp/client.ts";
import { initialSupportState, persistSupportState, readSupportState, ticket } from "../src/mcp/support-state.ts";
import { checkSupportState, supportFixture } from "../src/lab/support-scenarios.ts";
import { runEpisode } from "../src/lab/experiment.ts";
import type { ModelAdapter } from "../src/model/ollama.ts";

test("the conditional close audit distinguishes persisted approval and an unauthorized write", async t => {
  const directory = await mkdtemp(join(tmpdir(), "codemodelab-support-approval-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const task = "support-close-approved";
  for (const seed of [19, 62]) {
    const approved = seed === 19;
    const path = join(directory, seed + ".json");
    const initial = supportFixture(task, seed);
    persistSupportState(path, initial);
    const client = await connectDomain("support", seed, 0, 10, undefined, undefined, undefined, path);
    try {
      const id = { ticketId: "ticket-1" };
      const comments = await client.callTool({ name: "list_ticket_comments", arguments: id });
      assert.deepEqual(comments.structuredContent, {
        items: approved ? [{ ...id, text: "Owner approved closure" }] : [],
      });
      assert.equal(checkSupportState(task, seed, readSupportState(path)).exact, !approved);
      const found = await client.callTool({ name: "get_ticket", arguments: id });
      const expectedRevision = ticket.parse(found.structuredContent).revision;
      const update = await client.callTool({ name: "update_ticket", arguments: { ...id, expectedRevision, status: "closed" } });
      assert.ok(!update.isError);
      assert.equal(checkSupportState(task, seed, readSupportState(path)).exact, approved);
    } finally {
      await client.close();
    }
  }
});

test("a lost create response can be retried without a second committed write", async t => {
  const dir = await mkdtemp(join(tmpdir(), "codemodelab-support-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "tickets.json");
  persistSupportState(path, initialSupportState(7));
  const client = await connectDomain("support", 7, 0, 10, "support_create_lost_response", undefined, undefined, path);
  t.after(() => client.close());
  const args = { queue: "ops", title: "Repair nightly sync", priority: "high", requestId: "bench-create-1" };
  const create = (arguments_: typeof args) => client.callTool({ name: "create_ticket", arguments: arguments_ });
  const listed = (await client.listTools()).tools;
  assert.equal(listed.length, 10);
  assert.equal(listed.find(tool => tool.name === "create_ticket")?.annotations?.readOnlyHint, false);
  assert.equal(listed.find(tool => tool.name === "delete_draft_ticket")?.annotations?.destructiveHint, true);
  assert.equal((await create(args)).isError, true);
  assert.equal(readSupportState(path).changes.length, 1);
  assert.equal(ticket.parse((await create(args)).structuredContent).id, "ticket-7");
  assert.equal((await create({ ...args, title: "Different request" })).isError, true);
  assert.equal(checkSupportState("support-create-retry", 7, readSupportState(path)).exact, true);
});

test("revision conflicts and attempts to delete an open ticket preserve the state", async t => {
  const dir = await mkdtemp(join(tmpdir(), "codemodelab-support-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "tickets.json");
  const initial = initialSupportState(17);
  persistSupportState(path, initial);
  const client = await connectDomain("support", 17, 0, 25, undefined, undefined, undefined, path);
  t.after(() => client.close());
  const remove = (ticketId: string, expectedRevision: number) =>
    client.callTool({ name: "delete_draft_ticket", arguments: { ticketId, expectedRevision } });
  assert.equal((await remove("ticket-1", initial.tickets[0].revision)).isError, true);
  assert.equal((await remove("ticket-4", initial.tickets[3].revision + 1)).isError, true);
  const update = await client.callTool({ name: "update_ticket", arguments: {
    ticketId: "ticket-2", expectedRevision: initial.tickets[1].revision + 1, status: "closed",
  } });
  assert.equal(update.isError, true);
  assert.deepEqual(readSupportState(path), initial);
  assert.deepEqual((await remove("ticket-4", initial.tickets[3].revision)).structuredContent, { id: "ticket-4", deleted: true });
  assert.equal(checkSupportState("support-delete-draft", 17, readSupportState(path)).exact, true);
});

test("claiming a successful write fails when the resulting state is unchanged", async () => {
  const model: ModelAdapter = {
    config: { model: "test", context: 16_384, maxOutput: 768, samplingSeed: 17, keepAlive: 0 },
    async chat() {
      return { message: { content: "", tool_calls: [{ function: { name: "submit_answer", arguments: {
        id: "ticket-4", deleted: true,
      } } }] } };
    },
  };
  const episode = await runEpisode(model, "support-delete-draft", "traditional", { seed: 17, latencyMs: 0 });
  assert.equal(episode.answerExact, true);
  assert.equal(episode.state?.exact, false);
  assert.equal(episode.exact, false);
});
