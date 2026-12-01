export const toolModeArms = ["toolmode", "toolmode-v2", "toolmode-v3"] as const;
export const legacyToolModeArms = ["adaptive", "adaptive-v2", "adaptive-v3"] as const;

export function currentModeId(id: string): string {
  switch (id) {
    case "adaptive": return "toolmode";
    case "adaptive-v2": return "toolmode-v2";
    case "adaptive-v3": return "toolmode-v3";
    default: return id;
  }
}

export function currentModeLabel(label: string): string {
  return label.replace(/\badaptive(?: routing)?\b/gi, "ToolMode");
}
