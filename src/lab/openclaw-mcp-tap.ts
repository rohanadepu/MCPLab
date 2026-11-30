import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const [log, domain, ...args] = process.argv.slice(2);
const server = fileURLToPath(new URL("../mcp/server.ts", import.meta.url));
const child = spawn(process.execPath, [server, domain, ...args], { stdio: ["pipe", "pipe", "inherit"] });
const calls = new Map<number | string, string>();
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);

createInterface({ input: process.stdin }).on("line", line => {
  try {
    const m = JSON.parse(line);
    if (m.method === "tools/call" && m.id != null) {
      calls.set(m.id, m.params?.name);
      appendFileSync(log, JSON.stringify({ domain, id: m.id, name: m.params?.name, arguments: m.params?.arguments }) + "\n");
    }
  } catch {}
});
createInterface({ input: child.stdout }).on("line", line => {
  try {
    const m = JSON.parse(line);
    const name = calls.get(m.id);
    if (name) {
      calls.delete(m.id);
      appendFileSync(log, JSON.stringify({ domain, id: m.id, name, ok: !m.error && !m.result?.isError }) + "\n");
    }
  } catch {}
});
child.on("close", code => process.exit(code ?? 1));
process.on("SIGTERM", () => child.kill("SIGTERM"));
