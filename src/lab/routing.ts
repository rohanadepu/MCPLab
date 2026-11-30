export const fixedStrategies = ["traditional", "search", "code"] as const;
export type FixedStrategy = typeof fixedStrategies[number];

const bulkData = /\b(?:events?|logs?|telemetry|diagnostics?)\b/i;
const aggregation = /\b(?:count|counts|histogram|aggregate|tally|group|sum|total|totals)\b/i;
const maxDirectCatalogTokens = 2_000;
const scope = /\b(?:each|every|all|across|per)\b/i;

export function chooseStrategy(
  instruction: string, catalogSchemaBytes: number, context: number, maxOutput: number,
) {
  const estimatedCatalogTokens = Math.ceil(catalogSchemaBytes / 4);
  const directCatalogTokenLimit = Math.max(0, Math.min(maxDirectCatalogTokens, Math.floor((context - maxOutput) / 4)));
  const bulkAggregation = bulkData.test(instruction) && aggregation.test(instruction) && scope.test(instruction);
  const choice: { strategy: FixedStrategy; reason: string } = bulkAggregation
    ? { strategy: "code", reason: "Reduce a likely large result before sending it to the model." }
    : estimatedCatalogTokens <= directCatalogTokenLimit
      ? { strategy: "traditional", reason: "The full catalog fits the upfront schema allowance." }
      : { strategy: "search", reason: "The full catalog exceeds the upfront schema allowance." };
  return { ...choice, catalogSchemaBytes, estimatedCatalogTokens, directCatalogTokenLimit, bulkAggregation };
}
