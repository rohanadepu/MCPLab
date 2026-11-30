import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { executeJavaScript } from "../src/sandbox/sandbox.ts";

const options = { signal: new AbortController().signal, timeoutMs: 1_000, maxCalls: 4 };

test("guest can overlap and combine permitted asynchronous operations", async () => {
  let active = 0;
  let maximum = 0;
  const result = await executeJavaScript(
    "return (await Promise.all([tools.lookup({ id: 2 }), tools.lookup({ id: 3 })])).reduce((a,b) => a+b);",
    ["lookup"],
    async (_, args) => {
      maximum = Math.max(maximum, ++active);
      await delay(20);
      active--;
      return { ok: true, value: args.id };
    }, options,
  );
  assert.deepEqual(result, { ok: true, value: 5 });
  assert.equal(maximum, 2);
});

test("guest cannot see host capabilities or invoke an unrevealed tool", async () => {
  const noTools = async () => assert.fail("The broker should not be invoked");
  const capabilities = await executeJavaScript(
    "return [typeof fetch, typeof process, typeof require, typeof readFile, typeof Deno];",
    [], noTools, options,
  );
  assert.deepEqual(capabilities, { ok: true, value: Array(5).fill("undefined") });
  const rejected = await executeJavaScript('return await invokeTool("other", "{}");', [], noTools, options);
  assert.equal(rejected.ok, false);
});

test("guest deadlines, aggregate calls, heap size and output bytes are bounded", async () => {
  let calls = 0;
  const run = (source: string, timeoutMs = options.timeoutMs) => executeJavaScript(
    source, ["lookup"],
    async () => {
      calls++;
      return { ok: true, value: 1 };
    },
    { ...options, maxCalls: 1, timeoutMs },
  );
  assert.equal((await run("while (true) {}", 300)).ok, false);
  assert.equal((await run("return new ArrayBuffer(32 * 1024 * 1024);")).ok, false);
  const oversized = await run('return "x".repeat(25000);');
  assert.equal(oversized.ok, false);
  assert.equal(oversized.errorCode, "output_too_large");
  assert.match(oversized.error, /return only the requested fields or counts/);
  assert.equal((await run("await tools.lookup(); return await tools.lookup();")).ok, false);
  assert.equal(calls, 1);
});

test("guest cleanup aborts a pending broker request", async () => {
  let cancelled = false;
  const controller = new AbortController();
  const result = await executeJavaScript("return await tools.lookup();", ["lookup"], async (_, _args, signal) => {
    signal.addEventListener("abort", () => { cancelled = true; }, { once: true });
    controller.abort();
    await delay(1_000, undefined, { signal });
    return { ok: true, value: null };
  }, { ...options, signal: controller.signal });
  assert.deepEqual(result, { ok: false, error: "Cancelled" });
  assert.equal(cancelled, true);
});
