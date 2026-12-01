import type { CSSProperties } from "react";
import { integer, milliseconds } from "./recordings";

const modes: Record<string, { name: string; color: string }> = {
  "mcp-dispatch-v3": { name: "MCP Dispatch", color: "#c4f58a" },
  "mcp-dispatch": { name: "MCP Dispatch (frozen)", color: "#82aefc" },
  search: { name: "Search-based MCP", color: "#6edacb" },
  traditional: { name: "Traditional MCP", color: "#afa6f7" },
  code: { name: "Code Mode", color: "#efab71" },
  "mcp-dispatch-v2": { name: "MCP Dispatch (first shortlist)", color: "#e9d07c" },
  "openclaw-search": { name: "OpenClaw Search", color: "#ee9adf" },
  "openclaw-direct": { name: "OpenClaw Direct", color: "#f49aa0" },
  "openclaw-code": { name: "OpenClaw Code", color: "#a7c5dd" },
};

export const metricLabels = {
  tokens: "Total tokens", uncached: "Uncached + output", elapsedMs: "Elapsed time", requests: "Model calls", toolCalls: "MCP tool calls",
} as const;
export type Metric = keyof typeof metricLabels;
export const modeInfo = (id: string) => modes[id] ?? { name: id, color: "#97aabf" };
export const color = (value: string): CSSProperties => ({ "--benchmark-series": value }) as CSSProperties;
export const unique = <T,>(values: T[]) => [...new Set(values)];
export const orderedModes = (ids: string[]) => [
  ...Object.keys(modes).filter(id => ids.includes(id)),
  ...unique(ids.filter(id => !Object.hasOwn(modes, id))),
];

export function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const group = groups.get(name);
    if (group) group.push(item);
    else groups.set(name, [item]);
  }
  return groups;
}

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const midpoint = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[midpoint] : (sorted[midpoint - 1] + sorted[midpoint]) / 2;
}

export function measurement(metric: Metric, value: number) {
  if (metric === "elapsedMs") return milliseconds(value);
  return integer.format(value);
}
