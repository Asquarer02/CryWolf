import { findProblems } from "./checks.ts";
import type { Config, TestCase } from "./config.ts";
import { type Grade, gradeAnswer } from "./grader.ts";
import {
  askUntilUsable,
  type ModelAnswer,
  ModelCallError,
  type ModelClient,
} from "./model-client.ts";
import { runAll } from "./run-all.ts";
import {
  decideVerdict,
  mean,
  type RunResult,
  type Verdict,
} from "./verdict.ts";

export interface Comparison {
  oldPrompt: string;
  newPrompt: string;
  cases: TestCase[];
  config: Config;
}

/** One answer. Use `passed` to tell whether it is good. */
export interface Run {
  answer: ModelAnswer;
  /** What the code checks found. */
  problems: string[];
  /**
   * Missing when the case has no questions or a code check failed. "failed" is
   * a grading that didn't work, not a no.
   */
  grade?: Grade | "failed";
}

/** A case with its answers from both prompts. An answer that never came leaves no run. */
export interface ComparedCase {
  testCase: TestCase;
  old: Run[];
  new: Run[];
}

export interface ComparisonResult {
  verdict: Verdict;
  cases: ComparedCase[];
  /** How many calls were made, not counting retries. */
  calls: number;
  /** Why each call without an answer failed. */
  failedCalls: string[];
}

export interface PlannedCalls {
  toWrite: number;
  /** The most there can be. An answer that fails a code check isn't graded. */
  toGrade: number;
}

/** The most calls `comparePrompts` can make, not counting repeats. */
export function planCalls({
  cases,
  config,
}: Pick<Comparison, "cases" | "config">): PlannedCalls {
  const answersPerCase = 2 * config.runs;
  const withQuestions = cases.filter((c) => c.questions.length > 0);
  return {
    toWrite: cases.length * answersPerCase,
    toGrade: withQuestions.length * answersPerCase,
  };
}

/**
 * The largest share of either prompt's answers that can be missing before the
 * verdict is Incomplete. docs/statistics.md explains why.
 */
export const MOST_MISSING_SHARE = 0.2;

type Side = "old" | "new";

export interface Models {
  writer: ModelClient;
  /** Only needed when a case has questions. */
  grader?: ModelClient | undefined;
}

/** Runs both prompts on every case and decides whether the new one got worse. */
export async function comparePrompts(
  { oldPrompt, newPrompt, cases, config }: Comparison,
  { writer, grader }: Models,
): Promise<ComparisonResult> {
  const compared: ComparedCase[] = cases.map((testCase) => ({
    testCase,
    old: [],
    new: [],
  }));
  const failedCalls: string[] = [];
  let calls = 0;
  const planned = cases.length * config.runs;
  const isTooMany = (missing: number) => missing / planned > MOST_MISSING_SHARE;
  /** Answers that never came or could not be graded. */
  const lost = { old: 0, new: 0 };

  const collect = async (side: Side, { testCase, ...runs }: ComparedCase) => {
    const prompt = side === "old" ? oldPrompt : newPrompt;
    /** Undefined when the call fails or is no longer worth making. */
    const attempt = async <T>(call: () => Promise<T>) => {
      // The verdict can only be Incomplete now, so don't use up the quota.
      if (isTooMany(lost.old) || isTooMany(lost.new)) return undefined;
      calls += 1;
      try {
        return await call();
      } catch (error) {
        if (!(error instanceof ModelCallError)) throw error;
        failedCalls.push(error.message);
        lost[side] += 1;
        return undefined;
      }
    };

    const { input, facts, checks, questions } = testCase;
    const answer = await attempt(() =>
      askUntilUsable((limit) =>
        writer.ask(fillIn(prompt, input), {
          maxTokens: config.model.max_tokens,
          ...limit,
        }),
      ),
    );
    if (!answer) return;
    const run: Run = { answer, problems: findProblems(answer.text, checks) };
    // An answer that already failed isn't worth a call to the grader.
    if (questions.length > 0 && run.problems.length === 0) {
      if (!grader) throw new Error("A case has questions, but no grader");
      run.grade =
        (await attempt(() =>
          gradeAnswer(
            grader,
            { input, facts, answer: answer.text, questions },
            { maxTokens: config.grader?.max_tokens },
          ),
        )) ?? "failed";
    }
    runs[side].push(run);
  };
  // Old and new take turns, so provider trouble hits both alike.
  const tasks = Array.from({ length: config.runs }, () =>
    compared.flatMap((c) => [() => collect("old", c), () => collect("new", c)]),
  ).flat();
  await runAll(tasks);

  const old = runResults(compared.map((c) => c.old));
  const now = runResults(compared.map((c) => c.new));
  const verdict = decideVerdict(
    compared.map((_, n) => ({ old: old?.[n] ?? [], new: now?.[n] ?? [] })),
    {
      biggestOkDrop: config.biggest_ok_drop,
      incomplete: isTooMany(lost.old) || isTooMany(lost.new) || !old || !now,
    },
  );
  return { verdict, cases: compared, calls, failedCalls };
}

/** Undefined when the grading failed, so nobody knows. */
export function passed({ problems, grade }: Run): boolean | undefined {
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
export function runResults(cases: Run[][]): RunResult[][] | undefined {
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

/** Undefined when no run was graded. */
function yesShare(runs: Run[]): number | undefined {
  const grades = runs.flatMap(({ grade }) =>
    grade && grade !== "failed" ? [Number(grade.passed)] : [],
  );
  return grades.length > 0 ? mean(grades) : undefined;
}

/** Puts the input where the prompt says `{{input}}`, or else after the prompt. */
function fillIn(prompt: string, input: string): string {
  const filled = prompt.replaceAll(/\{\{\s*input\s*\}\}/g, () => input);
  return filled === prompt ? `${prompt.trimEnd()}\n\n${input}` : filled;
}
