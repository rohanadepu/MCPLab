import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { Domain, Fault } from "./domain-tools.ts";
import type { CatalogSize } from "./catalog.ts";
import type { FixtureProfile } from "./fixtures.ts";

const serverFile = fileURLToPath(new URL("./server.ts", import.meta.url));

export async function connectDomain(
  domain: Domain, seed: number, latencyMs = 0, catalogSize: CatalogSize = 10, fault?: Fault, signal?: AbortSignal, fixture?: FixtureProfile, supportFile?: string,
) {
  const client = new Client({ name: "codemodelab-runner", version: "0.1.0" }, { versionNegotiation: { mode: { pin: "2026-07-28" } } });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverFile, domain, String(seed), String(latencyMs), String(catalogSize), fault ?? "", JSON.stringify(fixture ?? {}), supportFile ?? ""],
    stderr: "inherit",
  });
  try {
    await client.connect(transport, { signal });
    return client;
  } catch (error) {
    await transport.close();
    throw error;
  }
}
