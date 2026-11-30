import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sandboxLimits } from "./protocol.ts";
import { prepareSource } from "./source.ts";
import type { GuestMessage, Outcome, ParentMessage } from "./protocol.ts";

const worker = fileURLToPath(new URL("./worker.ts", import.meta.url));

export async function executeJavaScript(
  source: string,
  names: string[],
  call: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<Outcome>,
  options: { signal: AbortSignal; timeoutMs: number; maxCalls: number },
): Promise<Outcome> {
  if (Buffer.byteLength(source) > sandboxLimits.codeBytes) {
    return { ok: false, error: "Guest source exceeds the byte limit" };
  }
  if (options.signal.aborted) return { ok: false, error: "Cancelled" };
  let prepared: ReturnType<typeof prepareSource>;
  try {
    prepared = prepareSource(source);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "The source could not be parsed";
    return { ok: false, error: "JavaScript syntax error: " + detail.slice(0, 500), errorCode: "syntax" };
  }
  const allowed = new Set(names);
  const abort = new AbortController();
  const child = fork(worker, [], {
    env: {}, execArgv: ["--max-old-space-size=96"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const closed = new Promise<void>(resolve => { child.once("close", () => resolve()); });
  let calls = 0;
  let timeout: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;

  function send(message: ParentMessage) {
    if (child.connected) child.send(message, () => {});
  }

  try {
    return await new Promise<Outcome>(resolve => {
      onAbort = () => resolve({ ok: false, error: "Cancelled" });
      options.signal.addEventListener("abort", onAbort, { once: true });
      timeout = setTimeout(() => resolve({ ok: false, error: "Guest deadline exceeded" }), options.timeoutMs);
      child.once("error", () => resolve({ ok: false, error: "Sandbox worker could not start" }));
      child.once("exit", () => resolve({ ok: false, error: "Sandbox worker exited without a result" }));
      child.on("message", async (message: GuestMessage) => {
        if (message.type === "end") {
          resolve(message.outcome.ok && prepared.implicitReturn
            ? { ...message.outcome, implicitReturn: true } : message.outcome);
          return;
        }
        if (abort.signal.aborted) return;
        if (!allowed.has(message.name) || ++calls > options.maxCalls) {
          send({ type: "result", id: message.id, outcome: { ok: false, error: "Tool capability or call budget denied" } });
          return;
        }

        try {
          const outcome = await call(message.name, message.args, abort.signal);
          const bounded = Buffer.byteLength(JSON.stringify(outcome)) <= sandboxLimits.resultBytes
            ? outcome
            : { ok: false, error: "Tool response exceeds the byte limit" } as const;
          send({ type: "result", id: message.id, outcome: bounded });
        } catch {
          send({ type: "result", id: message.id, outcome: { ok: false, error: "Tool broker failed" } });
        }
      });
      send({ type: "start", source: prepared.source, names: [...allowed], timeoutMs: options.timeoutMs });
    });
  } finally {
    if (onAbort) options.signal.removeEventListener("abort", onAbort);
    clearTimeout(timeout);
    abort.abort();
    child.kill("SIGKILL");
    await closed;
  }
}
