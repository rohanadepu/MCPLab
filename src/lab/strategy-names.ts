export const dispatchArms = ["mcp-dispatch", "mcp-dispatch-v2", "mcp-dispatch-v3"] as const;
export const legacyDispatchArms = ["adaptive", "adaptive-v2", "adaptive-v3", "toolmode", "toolmode-v2", "toolmode-v3"] as const;

export function currentModeId(id: string): string {
  return id.replace(/^(?:adaptive|toolmode)(?=(?:-v[23])?$)/, "mcp-dispatch");
}

export function currentModeLabel(label: string): string {
  return label.replace(/\b(?:adaptive(?: routing)?|toolmode)\b/gi, "MCP Dispatch");
}
