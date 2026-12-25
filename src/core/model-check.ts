import { type Models, type Run, runResults } from "./answers.ts";
import {
  answerCases,
  type ComparedCase,
  type Comparison,
  MOST_MISSING_SHARE,
} from "./comparison.ts";
import { hasNewModel } from "./saved-answers.ts";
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
  /** Each case with its saved answers as `old` and its fresh ones as `new`. */
  cases: ComparedCase[];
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
  const fresh = await answerCases(prompt, setup, models, MOST_MISSING_SHARE);
  const cases = setup.cases.map((testCase, n) => ({
    testCase,
    old: saved[n] ?? [],
    new: fresh.runs[n] ?? [],
  }));
  const { calls, failedCalls } = fresh;
  const old = runResults(saved);
  const now = runResults(fresh.runs);
  if (fresh.isIncomplete || !old || !now) {
    return {
      status: "incomplete",
      isRealChange: false,
      numbers: null,
      cases,
      calls,
      failedCalls,
    };
  }
  // With no acceptable drop, any real change is either Worse or Better.
  const { verdict, numbers } = decideVerdict(
    cases.map((_, n) => ({ old: old[n] ?? [], new: now[n] ?? [] })),
    { biggestOkDrop: 0 },
  );
  const isRealChange = verdict === "Worse" || verdict === "Better";
  const isNewModel = hasNewModel(saved.flat(), fresh.runs.flat());
  return {
    status: isNewModel
      ? "new model"
      : isRealChange
        ? "new pass rate"
        : "unchanged",
    isRealChange,
    numbers,
    cases,
    calls,
    failedCalls,
  };
}
