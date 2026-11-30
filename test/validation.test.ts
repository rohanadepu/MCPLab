import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { parseSingleJsonBlock } from "../src/lab/final-answer.ts";
import { prepareSupportTrial } from "../src/lab/prepare-support-trial.ts";
import { checkSupportState, resumeTargetsFor } from "../src/lab/support-scenarios.ts";
import { connectDomain } from "../src/mcp/client.ts";
import { readSupportState, ticket } from "../src/mcp/support-state.ts";

test("cross-host answer scoring accepts one JSON block and rejects ambiguous replies", () => {
  const fenced = (json: string) => ["`".repeat(3) + "json", json, "`".repeat(3)].join("\n");
  const content = '{"id":"ticket-7"}';
  assert.deepEqual(parseSingleJsonBlock(content), { id: "ticket-7" });
  assert.deepEqual(parseSingleJsonBlock("Result\n" + fenced(content)), { id: "ticket-7" });
  assert.equal(parseSingleJsonBlock(fenced(content) + "\n" + fenced('{"id":"ticket-8"}')), undefined);
  assert.equal(parseSingleJsonBlock("Ticket seven was closed"), undefined);
});

test("a fresh MCP session resumes exactly the remaining updates after a lost batch response", async () => {
  const dir = await mkdtemp(join(tmpdir(), "codemodelab-resume-"));
  const file = join(dir, "tickets.json");
  try {
    const seed = 62;
    const expected = resumeTargetsFor(seed);
    const interrupted = await prepareSupportTrial(file, "support-resume-batch", seed);
    assert.deepEqual(interrupted?.committedBeforeRestart.map(entry => entry.ticketId), expected.alreadyClosed);
    assert.deepEqual(interrupted?.calls.map(call => call.succeeded), [true, false]);
    assert.equal(checkSupportState("support-resume-batch", seed, readSupportState(file)).exact, false);

    const client = await connectDomain("support", seed, 0, 25, undefined, undefined, undefined, file);
    try {
      const list = await client.callTool({ name: "list_tickets", arguments: { queue: "ops", status: "open" } });
      const open = z.object({ items: z.array(ticket) }).parse(list.structuredContent).items;
      assert.deepEqual(open.map(row => row.id), expected.closedNow);
      for (const row of open) {
        const updated = await client.callTool({ name: "update_ticket", arguments: {
          ticketId: row.id, expectedRevision: row.revision, status: "closed",
        } });
        assert.equal(updated.isError, undefined);
      }
    } finally {
      await client.close();
    }

    const final = checkSupportState("support-resume-batch", seed, readSupportState(file));
    assert.equal(final.exact, true);
    assert.equal(final.committed.length, 4);
    assert.deepEqual(final.committed.slice(2).map(change => change.ticketId), expected.closedNow);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
