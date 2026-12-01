export const dispatchArms = ["mcp-dispatch", "mcp-dispatch-v2", "mcp-dispatch-v3"] as const;
export const legacyDispatchArms = ["adaptive", "adaptive-v2", "adaptive-v3", "toolmode", "toolmode-v2", "toolmode-v3"] as const;

export function currentModeId(id: string): string {
  return id.replace(/^(?:adaptive|toolmode)(?=(?:-v[23])?$)/, "mcp-dispatch");
}

export function currentRecordingLabel(label: string): string {
  return label.replace(/\bcodemodelab\b/gi, "MCPLab").replace(/\b(?:adaptive(?: routing)?|toolmode)\b/gi, "MCP Dispatch");
}
