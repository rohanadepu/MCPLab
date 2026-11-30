import { createHash } from "node:crypto";

function fingerprint(value: unknown) {
  const serialized = JSON.stringify(value, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    return Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)));
  });
  return createHash("sha256").update(serialized ?? "undefined").digest("hex");
}

/** Tracks evidence already delivered in this episode. Read operations always execute. */
export class RepeatedEvidence {
  readonly #seen = new Map<string, { value: string; turn: number }>();

  compare(operation: string, args: unknown, value: unknown, turn: number) {
    const key = operation + ":" + fingerprint(args);
    const actualValue = fingerprint(value);
    const previous = this.#seen.get(key);
    this.#seen.set(key, { turn, value: actualValue });
    return previous && previous.turn < turn && previous.value === actualValue ? previous.turn : undefined;
  }
}
