import { type Models, passed, type Run, runResults } from "./answers.ts";
import {
  answerCases,
  type ComparedCase,
  type Comparison,
  MOST_MISSING_SHARE,
} from "./comparison.ts";
import { newModels } from "./saved-answers.ts";
import { decideVerdict, type VerdictNumbers } from "./verdict.ts";

export interface ModelCheck {
  /**
   * "new model" is another model name, whatever the pass rates did. "new pass
   * rate" is a change that chance doesn't explain, under the same name.
   */
  status: "unchanged" | "new pass rate" | "new model" | "incomplete";
  /** Whether the pass rate really moved. It can, or not, with a new name. */
  isRealChange: boolean;
  /** Null when the check is incomplete. Old means saved, and new means fresh. */
  numbers: VerdictNumbers | null;
  /** The names of the models that aren't the same as before. */
  newModels: ReturnType<typeof newModels>;
  /**
   * Each case with its saved answers as `old` and its fresh ones as `new`. The
   * fresh ones are left out if nobody knows how good they are.
   */
  cases: ComparedCase[];
  /** Every fresh answer of each case, in order. */
  fresh: Run[][];
  calls: number;
  failedCalls: string[];
}

/**
 * Runs a prompt that nobody changed on every case again, and compares the
 * answers with its saved ones. What moved is then the model, or the grader.
 */
export async function checkModel(
  prompt: string,
  setup: Pick<Comparison, "cases" | "config">,
  models: Models,
  saved: Run[][],
): Promise<ModelCheck> {
  const { runs, isIncomplete, calls, failedCalls } = await answerCases(
    prompt,
    setup,
    models,
    MOST_MISSING_SHARE,
  );
  const cases = setup.cases.map((testCase, n) => ({
    testCase,
    old: saved[n] ?? [],
    new: onlyJudged(runs[n] ?? []),
  }));
  const old = runResults(cases.map((c) => c.old));
  const now = runResults(cases.map((c) => c.new));
  // With no acceptable drop, any real change is either Worse or Better.
  const { verdict, numbers } = decideVerdict(
    cases.map((_, n) => ({ old: old?.[n] ?? [], new: now?.[n] ?? [] })),
    { biggestOkDrop: 0 },
  );
  const found = {
    newModels: newModels(saved.flat(), runs.flat()),
    cases,
    fresh: runs,
    calls,
    failedCalls,
  };
  // Without numbers, no case is left to compare.
  if (isIncomplete || !numbers) {
    return {
      ...found,
      status: "incomplete",
      isRealChange: false,
      numbers: null,
    };
  }
  const isRealChange = verdict === "Worse" || verdict === "Better";
  const { writer, grader } = found.newModels;
  const status =
    writer || grader
      ? "new model"
      : isRealChange
        ? "new pass rate"
        : "unchanged";
  return { ...found, status, isRealChange, numbers };
}

/**
 * Drops the runs of a case if gradings failed and none worked. In a comparison
 * of two prompts, such runs count as the average of all cases. Here that would
 * move every such case a little the same way, and look like a real change.
 */
function onlyJudged(runs: Run[]): Run[] {
  const isGraded = runs.some(({ grade }) => grade && grade !== "failed");
  const isKnown = runs.every((run) => passed(run) !== undefined);
  return isGraded || isKnown ? runs : [];
}
