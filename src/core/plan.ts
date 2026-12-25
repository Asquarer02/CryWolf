import type { Run } from "./answers.ts";
import type { Config, TestCase } from "./config.ts";
import type { AnswerStore } from "./saved-answers.ts";

export interface PlannedCalls {
  toWrite: number;
  /** The most there can be. An answer that fails a code check isn't graded. */
  toGrade: number;
}

/** How a comparison gets the old prompt's answers. */
export type OldAnswersPlan =
  | {
      reuse: true;
      /** The saved runs of each case, in order. */
      runs: Run[][];
      /** Calls on top if the saved answers no longer hold. */
      toReplace: PlannedCalls;
      store: AnswerStore;
    }
  | { reuse: false; because: "turned off" | "call limit" }
  | {
      reuse: false;
      because: "none saved";
      /** Where to save the new ones. */
      store: AnswerStore;
    };

export interface ComparisonPlan {
  /** What it needs, not counting repeats or replacing saved answers. */
  calls: PlannedCalls;
  oldAnswers: OldAnswersPlan;
}

interface Setup {
  cases: TestCase[];
  config: Config;
}

/** Enough to notice a large change in the model, and cheap. */
export const RERUN_CASES = 5;

/**
 * Plans a comparison. Saved answers are only reused if there is room under
 * `max_calls` to find out that they no longer hold and replace them. So the
 * limit always holds, and a check that fits without saved answers also fits
 * with them.
 */
export async function planComparison(
  setup: Setup,
  store: AnswerStore,
): Promise<ComparisonPlan> {
  const { cases, config } = setup;
  const oneSide = planSaving(setup);
  const bothSides = add(oneSide, oneSide);
  if (!config.reuse_answers) {
    return {
      calls: bothSides,
      oldAnswers: { reuse: false, because: "turned off" },
    };
  }
  const runs = await store.load();
  if (!runs) {
    return {
      calls: bothSides,
      oldAnswers: { reuse: false, because: "none saved", store },
    };
  }
  // The reruns are picked at random, so this assumes cases with questions.
  const reruns = {
    toWrite: Math.min(RERUN_CASES, cases.length),
    toGrade: Math.min(RERUN_CASES, withQuestions(cases)),
  };
  if (isOverLimit(add(bothSides, reruns), config)) {
    return {
      calls: bothSides,
      oldAnswers: { reuse: false, because: "call limit" },
    };
  }
  return {
    calls: add(oneSide, reruns),
    oldAnswers: { reuse: true, runs, toReplace: oneSide, store },
  };
}

/** Plans the calls of `saveAnswers`: every case with one prompt. */
export function planSaving({ cases, config }: Setup): PlannedCalls {
  return {
    toWrite: cases.length * config.runs,
    toGrade: withQuestions(cases) * config.runs,
  };
}

/**
 * Whether a check of the model also has room under `max_calls` to make a new
 * set of answers once it finds a change.
 */
export function canReplaceAnswers(setup: Setup): boolean {
  const oneSide = planSaving(setup);
  return !isOverLimit(add(oneSide, oneSide), setup.config);
}

export function isOverLimit(
  { toWrite, toGrade }: PlannedCalls,
  { max_calls = Number.POSITIVE_INFINITY }: Config,
): boolean {
  return toWrite + toGrade > max_calls;
}

function withQuestions(cases: TestCase[]): number {
  return cases.filter((c) => c.questions.length > 0).length;
}

function add(a: PlannedCalls, b: PlannedCalls): PlannedCalls {
  return { toWrite: a.toWrite + b.toWrite, toGrade: a.toGrade + b.toGrade };
}
