import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { parseAnswer } from "./final-answer.ts";
import { comparisonArms } from "./openclaw-wire.ts";
import { evaluate, tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";

const taskId = z.custom<TaskId>(id => typeof id === "string" && Object.hasOwn(tasks, id));
const callArguments = z.record(z.string(), z.unknown());
const mcpLog = z.object({
  domain: z.string(), id: z.union([z.string(), z.number()]), name: z.string(),
  arguments: callArguments.optional(), ok: z.boolean().optional(),
});
const toolEvent = z.object({
  kind: z.string(), name: z.string(), startMs: z.number(), durationMs: z.number().optional(),
  input: z.unknown().optional(), output: z.unknown().optional(), brokered: z.boolean().optional(),
});
const mutation = z.object({ operation: z.string(), ticketId: z.string() });
const trace = z.object({
  trial: z.object({ id: z.string(), group: z.number(), task: taskId, seed: z.number(),
    catalogSize: z.number(), arm: z.enum(comparisonArms), schemaMode: z.string() }),
  answerExact: z.boolean().optional(),
  state: z.object({ exact: z.boolean(), recordsExact: z.boolean(), changesExact: z.boolean(),
    committed: z.array(mutation), expected: z.array(mutation) }).optional(),
  exact: z.boolean(), grounded: z.boolean(), outcome: z.string(), tokens: z.number().nullable(),
  observedTokens: z.number().nullable(), elapsedMs: z.number(), modelRequestMs: z.number(), requests: z.number(),
  toolCalls: z.number().optional(), route: z.object({ strategy: z.string() }).optional(),
  external: z.object({ modelCompleted: z.boolean(), calls: z.array(mcpLog).optional(),
    envelope: z.object({ final: z.string().nullable().optional() }).optional() }).optional(),
  episode: z.object({ rawCandidate: z.unknown().optional(), events: z.array(toolEvent).optional() }).optional(),
});
type Row = z.infer<typeof trace>;

function fencedExact(row: Row) {
  if (row.exact) return true;
  if (row.state?.exact === false || (row.external && !row.external.modelCompleted)) return false;
  const raw = row.external?.envelope?.final ?? row.episode?.rawCandidate;
  if (typeof raw !== "string") return false;
  const blocks = [...raw.matchAll(/\x60\x60\x60json\s*\n([\s\S]*?)\n\x60\x60\x60/gi)];
  return blocks.length === 1 && evaluate(row.trial.task, row.trial.seed, parseAnswer(blocks[0][1])).exact;
}

type Call = { name: string; args: Record<string, unknown>; ok: boolean };

function recordedCalls(row: Row): Call[] {
  if (row.episode) {
    return (row.episode.events ?? []).filter(event => event.kind === "tool" && event.brokered && event.durationMs !== undefined)
      .sort((a, b) => a.startMs + (a.durationMs ?? 0) - b.startMs - (b.durationMs ?? 0)).map(event => ({
        name: event.name,
        args: callArguments.safeParse(event.input).data ?? {},
        ok: z.object({ ok: z.boolean() }).safeParse(event.output).data?.ok === true,
      }));
  }
  const pending = new Map<string, Record<string, unknown>>();
  const result: Call[] = [];
  for (const entry of row.external?.calls ?? []) {
    const key = JSON.stringify([entry.domain, entry.id]);
    if (entry.ok === undefined) pending.set(key, entry.arguments ?? {});
    else {
      result.push({ name: entry.name, args: pending.get(key) ?? {}, ok: entry.ok });
      pending.delete(key);
    }
  }
  return result;
}

function writeWorkflowVerified(row: Row) {
  if (!row.state?.exact) return false;
  const calls = recordedCalls(row);
  const call = (name: string, args: Record<string, unknown> = {}, ok = true) =>
    (entry: Call) => entry.name === name && entry.ok === ok
      && Object.entries(args).every(([key, value]) => entry.args[key] === value);
  const sequence = (...stages: Array<(entry: Call) => boolean>) => {
    let index = -1;
    for (const stage of stages) {
      index = calls.findIndex((entry, position) => position > index && stage(entry));
      if (index === -1) return false;
    }
    return true;
  };
  switch (row.trial.task) {
    case "support-create-retry": {
      const key = { requestId: "bench-create-1" };
      return sequence(call("create_ticket", key, false), call("create_ticket", key), call("get_ticket", { ticketId: "ticket-7" }));
    }
    case "support-close-and-comment": {
      const id = { ticketId: "ticket-2" };
      return sequence(call("get_ticket", id), call("update_ticket", id), call("add_ticket_comment", id), call("get_ticket", id));
    }
    case "support-delete-draft": {
      const id = { ticketId: "ticket-4" };
      return sequence(call("get_ticket", id), call("delete_draft_ticket", id), call("list_tickets"));
    }
    case "support-bulk-close": {
      const updates = calls.flatMap((entry, index) => call("update_ticket")(entry) ? [index] : []);
      return updates.length === 3 && calls.findIndex(call("list_tickets")) >= 0
        && calls.findIndex(call("list_tickets")) < updates[0] && calls.findLastIndex(call("list_tickets")) > updates[2];
    }
    default: return false;
  }
}

function extraWrites(row: Row) {
  if (!row.state) return 0;
  const remaining = [...row.state.expected];
  return row.state.committed.filter(change => {
    const match = remaining.findIndex(expected => isDeepStrictEqual(expected, change));
    if (match < 0) return true;
    remaining.splice(match, 1);
    return false;
  }).length;
}

function pairedDelta(pairs: [Row, Row][], key: "tokens" | "elapsedMs" | "modelRequestMs") {
  const diffs = pairs.flatMap(([lab, claw]) => lab[key] == null || claw[key] == null ? [] : [lab[key] - claw[key]])
    .sort((a, b) => a - b);
  const n = diffs.length;
  return { n, median: n ? (diffs[Math.floor((n - 1) / 2)] + diffs[Math.floor(n / 2)]) / 2 : null };
}

const [directory] = process.argv.slice(2);
if (!directory) throw new Error("Usage: node src/lab/openclaw-report.ts <completed-results-dir>");
const read = async (name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
const plan = z.object({ openClawVersion: z.string(), config: z.unknown(),
  trials: z.array(z.looseObject({ id: z.string() })), host: z.unknown(), revision: z.string(), model: z.unknown() })
  .parse(await read("plan.json"));
const done = z.object({ status: z.literal("complete"), recorded: z.number() }).parse(await read("summary.json"));
if (done.recorded !== plan.trials.length) throw new Error("Run counts differ");
const rows = await Promise.all(plan.trials.map(async trial => {
  const raw = await read("traces/" + trial.id + ".json");
  if (!isDeepStrictEqual(raw.trial, trial)) throw new Error("Trace identity mismatch " + trial.id);
  return trace.parse(raw);
}));
const arms = [...new Set(rows.map(row => row.trial.arm))];
const grouped = Map.groupBy(rows, row => row.trial.group);
const cases = [...grouped.values()].map(group => {
  if (group.length !== arms.length || arms.some(arm => group.filter(row => row.trial.arm === arm).length !== 1)) {
    throw new Error("Incomplete comparison group");
  }
  const first = group[0].trial;
  if (group.some(({ trial }) => trial.task !== first.task || trial.seed !== first.seed
    || trial.catalogSize !== first.catalogSize || trial.schemaMode !== first.schemaMode)) {
    throw new Error("Mismatched scenario conditions in group " + first.group);
  }
  return group.map(row => ({ ...row, fencedExact: fencedExact(row), writeWorkflowVerified: row.state ? writeWorkflowVerified(row) : undefined }));
});
const comparisons = Object.fromEntries(arms.filter(arm => arm !== "adaptive").map(arm => {
  const pairs: [Row, Row][] = cases.map(group => [group.find(row => row.trial.arm === "adaptive")!,
    group.find(row => row.trial.arm === arm)!]);
  const exact = pairs.filter(([lab, claw]) => lab.exact && claw.exact);
  const states = pairs.filter(([lab, claw]) => lab.state?.exact && claw.state?.exact);
  const verified = exact.filter(([lab, claw]) => writeWorkflowVerified(lab) && writeWorkflowVerified(claw));
  const withFence = pairs.filter(([lab, claw]) => fencedExact(lab) && fencedExact(claw));
  return [arm, {
    bothExact: exact.length,
    ...(pairs.some(([lab]) => lab.state) ? {
      bothStatesExact: states.length,
      bothExactAndWorkflowVerified: verified.length,
      adaptiveMinusOtherTokensForVerifiedExactWorkflows: pairedDelta(verified, "tokens"),
      adaptiveMinusOtherTokensWhenBothStatesExact: pairedDelta(states, "tokens"),
      adaptiveMinusOtherElapsedMsWhenBothStatesExact: pairedDelta(states, "elapsedMs"),
    } : {}),
    adaptiveMinusOtherTokens: pairedDelta(exact, "tokens"),
    adaptiveMinusOtherElapsedMs: pairedDelta(exact, "elapsedMs"),
    adaptiveMinusOtherModelMs: pairedDelta(exact, "modelRequestMs"),
    bothExactAllowingSingleEmbeddedJsonBlock: withFence.length,
    adaptiveMinusOtherTokensAllowingSingleEmbeddedJsonBlock: pairedDelta(withFence, "tokens"),
  }];
}));
console.log(JSON.stringify({
  host: plan.host, revision: plan.revision, model: plan.model, openClawVersion: plan.openClawVersion,
  config: plan.config, cases: cases.map(group => group.map(({ external, episode, ...row }) => row)), comparisons,
  scores: Object.fromEntries(arms.map(arm => {
    const selected = rows.filter(row => row.trial.arm === arm);
    return [arm, { attempts: selected.length, exact: selected.filter(row => row.exact).length,
      exactAnswer: selected.filter(row => row.answerExact ?? row.exact).length,
      ...(selected.some(row => row.state) ? {
        exactState: selected.filter(row => row.state?.exact).length,
        stateAndWorkflowVerified: selected.filter(writeWorkflowVerified).length,
        trialsWithExtraWrites: selected.filter(row => extraWrites(row) > 0).length,
        extraWrites: selected.reduce((total, row) => total + extraWrites(row), 0),
      } : {}),
      exactWithRequiredTools: selected.filter(row => row.exact && row.grounded).length,
      exactAllowingSingleEmbeddedJsonBlock: selected.filter(fencedExact).length }];
  })),
}, null, 2));
