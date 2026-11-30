import type { Tool } from "@modelcontextprotocol/client";
import { chooseStrategy } from "./routing.ts";

const maxCatalogSize = 25;
const maxShortlistSize = 3;
const maxShortlistBytes = 4_096;
const generic = new Set("get list search find read lookup fetch retrieve query show report return give use from with the a an of on to in for and or by its as is id ids exact record data item all each result".split(" "));
const mutationIntent: Readonly<Record<string, RegExp>> = {
  add: /\b(?:add|append|post)\b/i,
  create: /\b(?:create|file)\b/i,
  delete: /\b(?:delete|remove|erase)\b/i,
  update: /\b(?:update|set|change|close|reopen|mark|assign|rename)\b/i,
};

function keywords(text: string) {
  return new Set((text.toLowerCase().match(/[a-z]{2,}/g) ?? [])
    .map(word => word.replace(/ies$/, "y").replace(/(?<!s)s$/, ""))
    .filter(word => !generic.has(word)));
}

export function chooseShortlistStrategy(
  instruction: string, catalog: readonly Tool[], schemaBytes: ReadonlyMap<string, number>,
  catalogSchemaBytes: number, context: number, maxOutput: number, refined = false,
) {
  const baseline = chooseStrategy(instruction, catalogSchemaBytes, context, maxOutput);
  if (baseline.strategy === "code" || catalog.length > maxCatalogSize) return baseline;

  const request = keywords(instruction);
  const exactLookup = /\b(?:look up|lookup|fetch|by (?:exact )?id)\b/i.test(instruction);
  const ranked = catalog.flatMap(tool => {
    const action = tool.name.split("_")[0];
    const mutation = mutationIntent[action];
    if (tool.annotations?.readOnlyHint !== true && !mutation?.test(instruction)) return [];
    const name = [...keywords(tool.name)];
    const nameOverlap = name.filter(word => request.has(word)).length;
    if (!nameOverlap) return [];
    const descriptionOverlap = [...keywords(tool.description ?? "")].filter(word => request.has(word)).length;
    const actionMatch = /^[a-z]+$/i.test(action) && new RegExp(`\\b${action}\\b`, "i").test(instruction);
    const score = 5 * nameOverlap + Math.min(descriptionOverlap, 4)
      + (tool.annotations?.readOnlyHint !== true || actionMatch ? 3 : 0)
      + (refined && exactLookup && action === "get" ? 4 : 0)
      - (refined ? 3 * (name.length - nameOverlap) : 0);
    return [{ tool, score }];
  }).sort((left, right) => right.score - left.score || left.tool.name.localeCompare(right.tool.name));

  const top = ranked[0]?.score ?? 0;
  const candidates = ranked.filter(item => item.score >= Math.max(7, top - (refined ? 2 : 4)));
  const schemaTokenBudget = Math.floor((context - maxOutput) / 4);
  const room = Math.max(0, Math.min(maxShortlistBytes, schemaTokenBudget * 4));
  const names = candidates.map(({ tool }) => tool.name);
  if (names.length && names.length <= maxShortlistSize
    && names.reduce((total, name) => total + (schemaBytes.get(name) ?? Infinity), 0) <= room) {
    return { ...baseline, strategy: "search" as const, initiallyRevealed: names,
      reason: "Expose a small set of relevant schemas and keep search available." };
  }
  return { ...baseline, strategy: "search" as const,
    reason: "Defer schemas until the model searches for the relevant tools." };
}
