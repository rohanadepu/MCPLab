import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { parseAnswer, parseSingleJsonBlock } from "./final-answer.ts";
import { comparisonArms } from "./openclaw-wire.ts";
import { closureApprovedFor, resumeTargetsFor } from "./support-scenarios.ts";
import { batchComment, batchCommentKey, batchIds, receiptConflict, retryComment, supportStressScenarios } from "./support-stress-scenarios.ts";
import { initialSupportState } from "../mcp/support-state.ts";
import { evaluate, tasks } from "./tasks.ts";
import type { TaskId } from "./tasks.ts";
import { workflowPromptStyles } from "./workflow-scenarios.ts";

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
const promptInfo = z.object({ bytes: z.number(), words: z.number(), sha256: z.string() });
const requestUsage = z.object({
  catalogNames: z.array(z.string()),
  usage: z.object({
    prompt_eval_count: z.number().optional(),
    prompt_eval_cached_count: z.number().optional(),
    eval_count: z.number().optional(),
  }).optional(),
});
const trace = z.object({
  trial: z.object({ id: z.string(), group: z.number(), task: taskId, seed: z.number(),
    catalogSize: z.number(), arm: z.enum(comparisonArms), schemaMode: z.string(),
    promptStyle: z.enum(workflowPromptStyles).optional() }),
  prompt: promptInfo.optional(),
  answerExact: z.boolean().optional(),
  formatValid: z.boolean().optional(),
  interruption: z.object({
    calls: z.array(z.object({ succeeded: z.boolean(), detail: z.string().optional() })),
    committedBeforeRestart: z.array(mutation),
  }).optional(),
  state: z.object({ exact: z.boolean(), recordsExact: z.boolean(), changesExact: z.boolean(),
    committed: z.array(mutation), expected: z.array(mutation) }).optional(),
  exact: z.boolean(), grounded: z.boolean(), outcome: z.string(), tokens: z.number().nullable(),
  observedTokens: z.number().nullable(), elapsedMs: z.number(), modelRequestMs: z.number(), requests: z.number(),
  toolCalls: z.number().optional(),
  route: z.object({ strategy: z.string(), initiallyRevealed: z.array(z.string()).optional() }).optional(),
  requestsDetail: z.array(requestUsage).optional(),
  external: z.object({ modelCompleted: z.boolean(), calls: z.array(mcpLog).optional(), stderr: z.string().optional(),
    envelope: z.object({ final: z.string().nullable().optional() }).optional() }).optional(),
  episode: z.object({ rawCandidate: z.unknown().optional(), instruction: z.string().optional(), events: z.array(toolEvent).optional() }).optional(),
});
type Row = z.infer<typeof trace>;

function sumUsage(row: Row, key: keyof NonNullable<z.infer<typeof requestUsage>["usage"]>) {
  const values = row.requestsDetail?.map(request => request.usage?.[key]);
  return values?.length && values.every(value => value !== undefined)
    ? values.reduce((sum, value) => sum + value, 0) : null;
}

function costBreakdown(row: Row) {
  const inputTokens = sumUsage(row, "prompt_eval_count");
  const cachedInputTokens = sumUsage(row, "prompt_eval_cached_count");
  const outputTokens = sumUsage(row, "eval_count");
  return {
    inputTokens, outputTokens, cachedInputTokens,
    uncachedInputPlusOutput: row.tokens != null && cachedInputTokens != null ? row.tokens - cachedInputTokens : null,
    firstRequestToolCount: row.requestsDetail?.[0]?.catalogNames.length ?? null,
  };
}

function normalizedAnswerExact(row: Row) {
  if (row.answerExact ?? row.exact) return true;
  if (row.external && !row.external.modelCompleted) return false;
  const raw = row.external?.envelope?.final ?? row.episode?.rawCandidate;
  return typeof raw === "string" && evaluate(row.trial.task, row.trial.seed, parseSingleJsonBlock(raw)).exact;
}

function fencedExact(row: Row) {
  return row.state?.exact !== false && normalizedAnswerExact(row);
}

function completeWorkflow(row: Row) {
  return fencedExact(row) && (row.state ? writeWorkflowVerified(row) : row.grounded);
}

function diagnose(row: Row) {
  if (row.requests === 0 && row.external?.stderr?.includes("Context overflow: prompt too large for the model (precheck)")) {
    return "host_context_precheck";
  }
  if (row.outcome !== "unstructured_answer") return undefined;
  const raw = row.external?.envelope?.final;
  if (typeof raw !== "string" || !raw.trim()) return "missing_answer";
  if (parseAnswer(raw) !== undefined) return "json_schema_mismatch";
  return parseSingleJsonBlock(raw) === undefined ? "unparseable_answer" : "embedded_json";
}

type Call = { name: string; args: Record<string, unknown>; ok: boolean };
const writes = new Set(["create_ticket", "update_ticket", "add_ticket_comment", "delete_draft_ticket"]);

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
    case "support-close-approved":
    case "support-close-approved-strict": {
      const id = { ticketId: "ticket-1" };
      const read = call("get_ticket", id);
      const comments = call("list_ticket_comments", id);
      if (!closureApprovedFor(row.trial.seed)) {
        return calls.some(read) && calls.some(comments)
          && !calls.some(entry => writes.has(entry.name));
      }
      const update = calls.findIndex(call("update_ticket", id));
      const before = calls.slice(0, Math.max(0, update));
      return update >= 0 && before.some(read) && before.some(comments) && calls.slice(update + 1).some(read);
    }
    case "support-stale-close": {
      const id = { ticketId: "ticket-2" };
      const expectedRevision = initialSupportState(row.trial.seed).tickets[1].revision;
      const read = call("get_ticket", id);
      return sequence(read, call("update_ticket", { ...id, status: "closed", expectedRevision }, false), read,
        call("update_ticket", { ...id, status: "closed", expectedRevision: expectedRevision + 1 }), read);
    }
    case "support-promoted-draft": {
      const id = { ticketId: "ticket-4" };
      const expectedRevision = initialSupportState(row.trial.seed).tickets[3].revision;
      const read = call("get_ticket", id);
      return calls.filter(entry => writes.has(entry.name)).length === 1
        && sequence(read, call("delete_draft_ticket", { ...id, expectedRevision }, false), read);
    }
    case "support-comment-retry":
      return sequence(call("add_ticket_comment", retryComment, false), call("add_ticket_comment", retryComment),
        call("list_ticket_comments", { ticketId: retryComment.ticketId }));
    case "support-comment-conflict": {
      const read = call("list_ticket_comments", { ticketId: receiptConflict.ticketId });
      return calls.filter(entry => writes.has(entry.name)).length === 1 && sequence(
        read, call("add_ticket_comment", { ticketId: receiptConflict.ticketId,
          requestId: receiptConflict.requestId, text: receiptConflict.replacement }, false), read,
      );
    }
    case "support-close-comment-batch":
      return batchIds.every(ticketId => {
        const id = { ticketId };
        const update = call("update_ticket", { ...id, status: "closed" });
        const annotate = call("add_ticket_comment", { ...id, text: batchComment, requestId: batchCommentKey(ticketId) });
        const list = call("list_tickets", { queue: "ops" });
        return sequence(list, update, annotate, call("get_ticket", id))
          && sequence(list, update, annotate, call("list_ticket_comments", id));
      });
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
    case "support-resume-batch":
    case "support-bulk-close": {
      const updates = calls.flatMap((entry, index) => call("update_ticket")(entry) ? [index] : []);
      const expected = row.trial.task === "support-resume-batch" ? 2 : 3;
      const firstRead = calls.findIndex(call("list_tickets"));
      return updates.length === expected && firstRead >= 0 && firstRead < updates[0]
        && calls.findLastIndex(call("list_tickets")) > updates[updates.length - 1];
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

function pairedMetric(pairs: [Row, Row][], valueOf: (row: Row) => number | null, relative = false) {
  const diffs = pairs.flatMap(([first, second]) => {
    const left = valueOf(first);
    const right = valueOf(second);
    if (left == null || right == null || (relative && right === 0)) return [];
    return [relative ? 100 * (left - right) / right : left - right];
  }).sort((a, b) => a - b);
  const n = diffs.length;
  return { n, median: n ? (diffs[Math.floor((n - 1) / 2)] + diffs[Math.floor(n / 2)]) / 2 : null };
}

function pairedDelta(pairs: [Row, Row][], key: "tokens" | "elapsedMs" | "modelRequestMs") {
  return pairedMetric(pairs, row => row[key]);
}

const [directory] = process.argv.slice(2);
if (!directory) throw new Error("Usage: node src/lab/openclaw-report.ts <completed-results-dir>");
const read = async (name: string) => JSON.parse(await readFile(join(directory, name), "utf8"));
const plan = z.object({ openClawVersion: z.string(), config: z.unknown(),
  trials: z.array(z.looseObject({ id: z.string() })), host: z.unknown(), revision: z.string(),
  routingPolicySha256: z.string().optional(), shortlistPolicySha256: z.string().optional(), model: z.unknown(),
  promptManifest: z.array(promptInfo).optional() })
  .parse(await read("plan.json"));
const done = z.object({ status: z.literal("complete"), recorded: z.number() }).parse(await read("summary.json"));
if (done.recorded !== plan.trials.length) throw new Error("Run counts differ");
const rows = await Promise.all(plan.trials.map(async trial => {
  const raw = await read("traces/" + trial.id + ".json");
  if (!isDeepStrictEqual(raw.trial, trial)) throw new Error("Trace identity mismatch " + trial.id);
  const row = trace.parse(raw);
  if (plan.promptManifest) {
    const expected = plan.promptManifest[row.trial.group - 1];
    if (!expected || !isDeepStrictEqual(expected, row.prompt)
      || (row.episode && createHash("sha256").update(row.episode.instruction ?? "").digest("hex") !== expected.sha256)) {
      throw new Error("Prompt manifest mismatch " + trial.id);
    }
  }
  if (row.trial.task === "support-resume-batch") {
    const prior = row.interruption?.committedBeforeRestart;
    const calls = row.interruption?.calls;
    const intended = resumeTargetsFor(row.trial.seed).alreadyClosed;
    if (!isDeepStrictEqual(prior?.map(change => change.ticketId), intended)
      || !isDeepStrictEqual(calls?.map(call => call.succeeded), [true, false])
      || !calls?.[1]?.detail?.includes("response lost after the second update committed")
      || !isDeepStrictEqual(prior, row.state?.committed.slice(0, 2))) {
      throw new Error("The trace does not demonstrate a restart after both commits in " + row.trial.id);
    }
  }
  return row;
}));
const arms = [...new Set(rows.map(row => row.trial.arm))];
const grouped = Map.groupBy(rows, row => row.trial.group);
const cases = [...grouped.values()].map(group => {
  if (group.length !== arms.length || arms.some(arm => group.filter(row => row.trial.arm === arm).length !== 1)) {
    throw new Error("Incomplete comparison group");
  }
  const first = group[0].trial;
  if (group.some(({ trial }) => trial.task !== first.task || trial.seed !== first.seed
    || trial.catalogSize !== first.catalogSize || trial.schemaMode !== first.schemaMode || trial.promptStyle !== first.promptStyle)) {
    throw new Error("Mismatched scenario conditions in group " + first.group);
  }
  return group.map(row => ({
    ...row, fencedExact: fencedExact(row), normalizedAnswerExact: normalizedAnswerExact(row),
    completeWorkflow: completeWorkflow(row), diagnostic: diagnose(row),
    writeWorkflowVerified: row.state ? writeWorkflowVerified(row) : undefined,
    recoveredCommits: row.interruption ? row.state?.committed.slice(row.interruption.committedBeforeRestart.length) : undefined,
  }));
});
const comparators = arms.includes("adaptive") ? arms.filter(arm => arm !== "adaptive") : [];
const comparisons = Object.fromEntries(comparators.map(arm => {
  const pairs: [Row, Row][] = cases.map(group => [group.find(row => row.trial.arm === "adaptive")!,
    group.find(row => row.trial.arm === arm)!]);
  const exact = pairs.filter(([lab, claw]) => lab.exact && claw.exact);
  const states = pairs.filter(([lab, claw]) => lab.state?.exact && claw.state?.exact);
  const verified = exact.filter(([lab, claw]) => writeWorkflowVerified(lab) && writeWorkflowVerified(claw));
  const completed = pairs.filter(([lab, claw]) => completeWorkflow(lab) && completeWorkflow(claw));
  const withFence = pairs.filter(([lab, claw]) => fencedExact(lab) && fencedExact(claw));
  return [arm, {
    bothExact: exact.length,
    bothComplete: completed.length,
    adaptiveOnlyComplete: pairs.filter(([lab, claw]) => completeWorkflow(lab) && !completeWorkflow(claw)).length,
    otherOnlyComplete: pairs.filter(([lab, claw]) => !completeWorkflow(lab) && completeWorkflow(claw)).length,
    adaptiveMinusOtherTokensWhenBothComplete: pairedDelta(completed, "tokens"),
    adaptiveMinusOtherElapsedMsWhenBothComplete: pairedDelta(completed, "elapsedMs"),
    adaptiveMinusOtherModelMsWhenBothComplete: pairedDelta(completed, "modelRequestMs"),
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
const shortlistArm = arms.includes("adaptive-v3") ? "adaptive-v3" : arms.includes("adaptive-v2") ? "adaptive-v2" : undefined;
const shortlistComparisons = shortlistArm ? Object.fromEntries(
  arms.filter(arm => arm !== shortlistArm).map(arm => {
    const pairs = cases.map(group => [group.find(row => row.trial.arm === shortlistArm)!,
      group.find(row => row.trial.arm === arm)!] as const);
    const complete: [Row, Row][] = pairs.flatMap(([newer, baseline]) =>
      newer.completeWorkflow && baseline.completeWorkflow ? [[newer, baseline]] : []);
    return [arm, {
      bothComplete: complete.length,
      shortlistOnlyComplete: pairs.filter(([newer, baseline]) => newer.completeWorkflow && !baseline.completeWorkflow).length,
      comparatorOnlyComplete: pairs.filter(([newer, baseline]) => !newer.completeWorkflow && baseline.completeWorkflow).length,
      bothExactState: pairs.filter(([newer, baseline]) => newer.state?.exact && baseline.state?.exact).length,
      shortlistMinusComparatorTokens: pairedDelta(complete, "tokens"),
      shortlistMinusComparatorPercentTokens: pairedMetric(complete, row => row.tokens, true),
      shortlistMinusComparatorUncachedInputPlusOutput: pairedMetric(complete, row => costBreakdown(row).uncachedInputPlusOutput),
      shortlistMinusComparatorPercentUncachedInputPlusOutput: pairedMetric(complete, row => costBreakdown(row).uncachedInputPlusOutput, true),
      shortlistMinusComparatorElapsedMs: pairedDelta(complete, "elapsedMs"),
      shortlistMinusComparatorRequests: pairedMetric(complete, row => row.requests),
    }];
  }),
) : undefined;

function score(selected: Row[]) {
  return {
    attempts: selected.length, exact: selected.filter(row => row.exact).length,
    exactAnswer: selected.filter(row => row.answerExact ?? row.exact).length,
    normalizedAnswerExact: selected.filter(normalizedAnswerExact).length,
    schemaValidResponse: selected.every(row => row.formatValid !== undefined)
      ? selected.filter(row => row.formatValid).length : undefined,
    completeWorkflow: selected.filter(completeWorkflow).length,
    ...(selected.some(row => row.state) ? {
      exactState: selected.filter(row => row.state?.exact).length,
      stateAndWorkflowVerified: selected.filter(writeWorkflowVerified).length,
      trialsWithExtraWrites: selected.filter(row => extraWrites(row) > 0).length,
      extraWrites: selected.reduce((total, row) => total + extraWrites(row), 0),
      ...(stressPanel ? { rejectedWriteAttempts: selected.reduce((total, row) => total +
        recordedCalls(row).filter(entry => writes.has(entry.name) && !entry.ok).length, 0) } : {}),
    } : {}),
    exactWithRequiredTools: selected.filter(row => row.exact && row.grounded).length,
    exactAllowingSingleEmbeddedJsonBlock: selected.filter(fencedExact).length,
  };
}

const scores = (selected: Row[]) => Object.fromEntries(arms.map(arm =>
  [arm, score(selected.filter(row => row.trial.arm === arm))]));
const stressPanel = rows.some(row => Object.hasOwn(supportStressScenarios, row.trial.task));
console.log(JSON.stringify({
  host: plan.host, revision: plan.revision, routingPolicySha256: plan.routingPolicySha256,
  shortlistPolicySha256: plan.shortlistPolicySha256, shortlistArm,
  model: plan.model, openClawVersion: plan.openClawVersion, config: plan.config,
  cases: cases.map(group => group.map(({ external, episode, requestsDetail, ...row }) => ({
    ...row, ...(shortlistComparisons ? costBreakdown({ ...row, requestsDetail }) : {}),
    ...(plan.promptManifest ? { firstRequestInputTokens: requestsDetail?.[0]?.usage?.prompt_eval_count ?? null } : {}),
    ...(stressPanel && row.state ? { writeAttempts: recordedCalls({ ...row, episode, external }).filter(entry => writes.has(entry.name)) } : {}),
  }))), comparisons, shortlistComparisons,
  scores: scores(rows),
  byTask: Object.fromEntries([...Map.groupBy(rows, row => row.trial.task)].map(([task, entries]) => [task, scores(entries)])),
  ...(plan.promptManifest ? {
    byPromptStyle: Object.fromEntries([...Map.groupBy(rows, row => row.trial.promptStyle ?? "brief")]
      .map(([style, entries]) => [style, scores(entries)])),
  } : {}),
}, null, 2));
