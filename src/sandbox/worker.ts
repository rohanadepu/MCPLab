import { getQuickJS } from "quickjs-emscripten";
import type { QuickJSDeferredPromise } from "quickjs-emscripten";
import { sandboxLimits } from "./protocol.ts";
import type { GuestMessage, ParentMessage } from "./protocol.ts";

if (!process.send) throw new Error("Sandbox worker requires an IPC channel");
const send = (message: GuestMessage) => process.send!(message);

async function execute({ source, names, timeoutMs }: Extract<ParentMessage, { type: "start" }>) {
  const wasm = await getQuickJS();
  const runtime = wasm.newRuntime();
  const deadline = performance.now() + timeoutMs;
  runtime.setMemoryLimit(sandboxLimits.heapBytes);
  runtime.setMaxStackSize(sandboxLimits.stackBytes);
  runtime.setInterruptHandler(() => performance.now() >= deadline);

  const vm = runtime.newContext();
  const pending = new Map<number, QuickJSDeferredPromise>();
  let nextId = 0;
  let failureReported = false;

  function pump() {
    const step = runtime.executePendingJobs();
    if (step.error && !failureReported) {
      failureReported = true;
      try {
        const error = vm.dump(step.error) as { message?: string };
        send({ type: "end", outcome: { ok: false, error: error.message ?? "Guest job failed" } });
      } finally {
        step.error.dispose();
      }
    } else {
      step.error?.dispose();
    }
  }

  function receive(message: ParentMessage) {
    if (message.type !== "result") return;
    const deferred = pending.get(message.id);
    if (!deferred) return;
    pending.delete(message.id);
    vm.newString(JSON.stringify(message.outcome)).consume(value => deferred.resolve(value));
    deferred.dispose();
    pump();
  }

  process.on("message", receive);
  try {
    const allowed = new Set(names);
    vm.newFunction("invokeTool", (nameValue, argsValue) => {
      if (vm.typeof(nameValue) !== "string" || vm.typeof(argsValue) !== "string") {
        throw new Error("Tool calls require a name and a JSON object");
      }
      const name = vm.getString(nameValue);
      if (!allowed.has(name)) throw new Error("Tool has not been revealed");
      const serialized = vm.getString(argsValue);
      if (Buffer.byteLength(serialized) > sandboxLimits.argumentBytes) {
        throw new Error("Tool arguments exceed the byte limit");
      }
      const args: unknown = JSON.parse(serialized);
      if (!args || typeof args !== "object" || Array.isArray(args)) {
        throw new Error("Tool arguments must be a JSON object");
      }
      const id = nextId++;
      const promise = vm.newPromise();
      pending.set(id, promise);
      send({ type: "call", id, name, args: args as Record<string, unknown> });
      return promise.handle;
    }).consume(handle => vm.setProp(vm.global, "invokeTool", handle));

    // Model code executes inside the Wasm guest. The host sees JSON text and tool requests.
    const program = `
      (async () => {
        const bridge = invokeTool;
        const serialize = JSON.stringify.bind(JSON);
        const parse = JSON.parse.bind(JSON);
        let lastLog;
        const saveLog = (...values) => {
          if (!values.length) return;
          try {
            const encoded = serialize(values.length === 1 ? values[0] : values);
            if (typeof encoded === "string" && encoded.length <= ${sandboxLimits.logCharacters}) lastLog = encoded;
          } catch {}
        };
        const console = Object.freeze({ log: saveLog, info: saveLog, warn() {}, error() {} });
        const tools = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(
          ${JSON.stringify(names)}.map(name => [name, async (args = {}) => {
            const outcome = parse(await bridge(name, serialize(args)));
            if (!outcome.ok) throw new Error(outcome.error);
            return outcome.value;
          }])
        )));
        const answer = await (async () => {
          ${source}
        })();
        if (answer === undefined && lastLog !== undefined) {
          return serialize({ value: parse(lastLog), resultChannel: "console" });
        }
        return serialize({ value: answer });
      })()
    `;
    const handle = vm.unwrapResult(vm.evalCode(program, "generated.js"));
    const resolved = vm.resolvePromise(handle);
    handle.dispose();
    pump();
    const output = vm.unwrapResult(await resolved);
    const json = output.consume(value => vm.getString(value));
    if (failureReported) return;
    if (Buffer.byteLength(json) > sandboxLimits.outputBytes) {
      send({ type: "end", outcome: { ok: false, errorCode: "output_too_large",
        error: `Guest output exceeds the byte limit (${sandboxLimits.outputBytes} bytes). Reduce the data inside the script and return only the requested fields or counts.` } });
      return;
    }
    const parsed = JSON.parse(json);
    if (!Object.hasOwn(parsed, "value")) {
      send({ type: "end", outcome: { ok: false, errorCode: "missing_result",
        error: "The script finished without a JSON result. Put an explicit return in the outer body." } });
      return;
    }
    send({ type: "end", outcome: {
      ok: true, value: parsed.value,
      ...(parsed.resultChannel === "console" ? { resultChannel: "console" } as const : {}),
    } });
  } finally {
    process.off("message", receive);
    for (const deferred of pending.values()) deferred.dispose();
    vm.dispose();
    runtime.dispose();
  }
}

process.once("message", (message: ParentMessage) => {
  if (message.type !== "start") return;
  execute(message).catch((error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    const invalidArguments = detail.startsWith("Input validation error: Invalid arguments for tool")
      || /Tool (calls require|arguments must be) (a name and )?a JSON object/.test(detail);
    send({ type: "end", outcome: {
      ok: false, error: detail.slice(0, 1_000),
      ...(invalidArguments ? { errorCode: "invalid_arguments" } as const : {}),
    } });
  });
});
