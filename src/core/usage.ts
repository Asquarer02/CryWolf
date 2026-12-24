import type { Run } from "./answers.ts";
import type { ComparedCase } from "./comparison.ts";
import { mean } from "./verdict.ts";

/** What one answer took on average. Undefined when no case has it for both prompts. */
export interface Usage {
  tokensIn: number | undefined;
  tokensOut: number | undefined;
  responseTimeMs: number | undefined;
}

type Measure = (run: Run) => number | undefined;
type Average = (values: number[]) => number;

/**
 * Compares what writing the answers took. Grading is left out, because it is a
 * cost of the check and not of the prompt.
 */
export function compareUsage(cases: ComparedCase[]): {
  old: Usage;
  new: Usage;
} {
  const tokensIn = compare(cases, (run) => run.answer.tokens?.input, mean);
  const tokensOut = compare(cases, (run) => run.answer.tokens?.output, mean);
  // One answer stuck in a queue would dominate a mean.
  const time = compare(cases, (run) => run.answer.responseTimeMs, median);
  const side = (name: "old" | "new"): Usage => ({
    tokensIn: tokensIn?.[name],
    tokensOut: tokensOut?.[name],
    responseTimeMs: time?.[name],
  });
  return { old: side("old"), new: side("new") };
}

/**
 * Every case counts once, and only if both sides have a value for it. Otherwise
 * a failed call on a long case would make that prompt look cheaper.
 */
function compare(
  cases: ComparedCase[],
  measure: Measure,
  average: Average,
): { old: number; new: number } | undefined {
  const known = (runs: Run[]) =>
    runs.map(measure).filter((value) => value !== undefined);
  const both = cases
    .map((c) => ({ old: known(c.old), new: known(c.new) }))
    .filter((c) => c.old.length > 0 && c.new.length > 0);
  if (both.length === 0) return undefined;
  return {
    old: average(both.map((c) => average(c.old))),
    new: average(both.map((c) => average(c.new))),
  };
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const last = sorted.length - 1;
  // Both are the same one when the count is odd.
  return mean(sorted.slice(Math.floor(last / 2), Math.ceil(last / 2) + 1));
}
