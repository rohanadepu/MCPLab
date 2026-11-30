import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { domains, registerDomain } from "./domain-tools.ts";
import { isCatalogSize, registerDistractors } from "./catalog.ts";

const [domainName, seedText, latencyText, catalogText, faultText] = process.argv.slice(2);
const domain = domains.find(name => name === domainName);
if (!domain) throw new Error(`Choose a domain from ${domains.join(", ")}`);
const latency = Number(latencyText ?? 0);
const catalogSize = Number(catalogText ?? 10);
if (!isCatalogSize(catalogSize)) throw new Error("Unsupported tool catalog size");
const fault = faultText === "list_incidents_once" ? faultText : undefined;
if (!Number.isInteger(latency) || latency < 0 || latency > 10_000) throw new Error("Invalid latency");

serveStdio(() => {
  const server = new McpServer({ name: `codemodelab-${domain}`, version: "0.1.0" }, {
    capabilities: { tools: {} },
  });
  registerDomain(server, domain, Number(seedText ?? 1), latency, fault);
  registerDistractors(server, domain, catalogSize, latency);
  return server;
});
