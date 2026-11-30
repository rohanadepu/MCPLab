import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { domains, faults, registerDomain } from "./domain-tools.ts";
import { isCatalogSize, registerDistractors } from "./catalog.ts";

import { registerSupport } from "./support-tools.ts";
import { payloadProfiles } from "./fixtures.ts";

const [domainName, seedText, latencyText, catalogText, faultText, fixtureText, supportFile] = process.argv.slice(2);
const domain = domains.find(name => name === domainName);
if (!domain) throw new Error(`Choose a domain from ${domains.join(", ")}`);
const latency = Number(latencyText ?? 0);
const catalogSize = Number(catalogText ?? 10);
if (!isCatalogSize(catalogSize)) throw new Error("Unsupported tool catalog size");
const profile = z.strictObject({ payload: z.enum(payloadProfiles).optional(), pageCap: z.number().int().min(1).max(10).optional() })
  .parse(JSON.parse(fixtureText ?? "{}"));
const fault = faults.find(name => name === faultText);
if (!Number.isInteger(latency) || latency < 0 || latency > 10_000) throw new Error("Invalid latency");

serveStdio(() => {
  const server = new McpServer({ name: `codemodelab-${domain}`, version: "0.1.0" }, {
    capabilities: { tools: {} },
  });
  const seed = Number(seedText ?? 1);
  if (domain === "support") registerSupport(server, seed, latency, supportFile || undefined, fault === "support_create_lost_response");
  else registerDomain(server, domain, seed, latency, fault, profile);
  registerDistractors(server, domain, catalogSize, latency);
  return server;
});
