import { findProblems } from "./checks.ts";
import type { Config, TestCase } from "./config.ts";
import { type Grade, gradeAnswer } from "./grader.ts";
import {
  askUntilUsable,
  type ModelAnswer,
  ModelCallError,
  type ModelClient,
} from "./model-client.ts";
import { mean, type RunResult } from "./verdict.ts";

/** What is known about one answer. Use `passed` to tell whether it is good. */
export interface Judged {
  /** What the code checks found. */
  problems: string[];
  /**
   * Missing when the case has no questions or a code check failed. "failed" is
   * a grading that didn't work, not a no.
   */
  grade?: Pick<Grade, "passed"> | "failed";
}

/** One answer from a model that CryWolf asked. */
export interface Run extends Judged {
  answer: ModelAnswer;
  grade?: Grade | "failed";
}

/** Undefined when the grading failed, so nobody knows. */
export function passed({ problems, grade }: Judged): boolean | undefined {
  if (problems.length > 0) return false;
  if (grade === "failed") return undefined;
  return grade?.passed ?? true;
}

/**
 * What each run of one prompt counts for in its case's pass rate. A run whose
 * grading failed counts as the share of yes among the graded runs of its case,
 * or of all cases if its own has none. Leaving it out would lower the pass
 * rate, because runs that failed a code check always stay in. Undefined when
 * every grading failed, so there is nothing to go by.
 */
export function runResults(cases: Judged[][]): RunResult[][] | undefined {
  const overall = yesShare(cases.flat());
  const results: RunResult[][] = [];
  for (const runs of cases) {
    const estimate = yesShare(runs) ?? overall;
    const known = runs.flatMap((run) => passed(run) ?? estimate ?? []);
    if (known.length < runs.length) return undefined;
    results.push(known);
  }
  return results;
}

/** The cases whose pass rate changed, the biggest drops first, then the gains. */
export function changedCases(
  old: RunResult[][] | undefined,
  now: RunResult[][] | undefined,
): { index: number; change: number }[] {
  const passShare = (results: RunResult[] | undefined) =>
    mean((results ?? []).map(Number));
  return (
    (now ?? [])
      .map((results, index) => ({
        index,
        change: passShare(results) - passShare(old?.[index]),
      }))
      // A case with no answers on one side has no change to show.
      .filter(({ change }) => Math.abs(change) > 1e-9)
      .sort((a, b) => a.change - b.change)
  );
}

/** Undefined when no run was graded. */
function yesShare(runs: Judged[]): number | undefined {
  const grades = runs.flatMap(({ grade }) =>
    grade && grade !== "failed" ? [Number(grade.passed)] : [],
  );
  return grades.length > 0 ? mean(grades) : undefined;
}

export interface Models {
  writer: ModelClient;
  /** Only needed when a case has questions. */
  grader?: ModelClient | undefined;
}

/** Counts the answers that never came or could not be graded. */
export interface LossCount {
  add(): void;
  /** No more calls are made once this is true. */
  isTooMany(): boolean;
}

/** Gets answers and judges them, and keeps count of the model calls. */
export interface Answerer {
  /** Undefined when no answer came, or when it is no longer worth asking. */
  answer(
    prompt: string,
    testCase: TestCase,
    losses: LossCount,
  ): Promise<Run | undefined>;
  /** How many calls were made, not counting retries. */
  calls: number;
  /** Why each call without an answer failed. */
  failedCalls: string[];
}

export function createAnswerer(
  config: Config,
  { writer, grader }: Models,
): Answerer {
  /** Undefined when the call fails or is no longer worth making. */
  const attempt = async <T>(losses: LossCount, call: () => Promise<T>) => {
    if (losses.isTooMany()) return undefined;
    answerer.calls += 1;
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      answerer.failedCalls.push(error.message);
      losses.add();
      return undefined;
    }
  };

  const answerer: Answerer = {
    calls: 0,
    failedCalls: [],
    async answer(prompt, { input, facts, checks, questions }, losses) {
      const answer = await attempt(losses, () =>
        askUntilUsable((limit) =>
          writer.ask(fillIn(prompt, input), {
            maxTokens: config.model.max_tokens,
            ...limit,
          }),
        ),
      );
      if (!answer) return undefined;
      const run: Run = { answer, problems: findProblems(answer.text, checks) };
      // An answer that already failed isn't worth a call to the grader.
      if (questions.length > 0 && run.problems.length === 0) {
        if (!grader) throw new Error("A case has questions, but no grader");
        run.grade =
          (await attempt(losses, () =>
            gradeAnswer(
              grader,
              { input, facts, answer: answer.text, questions },
              { maxTokens: config.grader?.max_tokens },
            ),
          )) ?? "failed";
      }
      return run;
    },
  };
  return answerer;
}

/** Puts the input where the prompt says `{{input}}`, or else after the prompt. */
export function fillIn(prompt: string, input: string): string {
  const filled = prompt.replaceAll(/\{\{\s*input\s*\}\}/g, () => input);
  return filled === prompt ? `${prompt.trimEnd()}\n\n${input}` : filled;
}
