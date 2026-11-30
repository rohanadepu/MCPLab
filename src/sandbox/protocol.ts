export const sandboxLimits = {
  codeBytes: 16 * 1024,
  argumentBytes: 8 * 1024,
  resultBytes: 64 * 1024,
  outputBytes: 16 * 1024,
  logCharacters: 2_048,
  heapBytes: 16 * 1024 * 1024,
  stackBytes: 512 * 1024,
} as const;

export type Outcome =
  | { ok: true; value: unknown; resultChannel?: "console"; implicitReturn?: true }
  | { ok: false; error: string; errorCode?: "syntax" | "missing_result" | "invalid_arguments" | "output_too_large" | "duplicate_script"; retryExhausted?: true };
export type ParentMessage =
  | { type: "start"; source: string; names: string[]; timeoutMs: number }
  | { type: "result"; id: number; outcome: Outcome };
export type GuestMessage =
  | { type: "call"; id: number; name: string; args: Record<string, unknown> }
  | { type: "end"; outcome: Outcome };
