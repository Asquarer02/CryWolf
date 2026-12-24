import { findProblems } from "./checks.ts";
import type { Config, TestCase } from "./config.ts";
import { type Grade, gradeAnswer } from "./grader.ts";
import {
  type ModelAnswer,
  ModelCallError,
  type ModelClient,
} from "./model-client.ts";
import { decideVerdict, type Verdict } from "./verdict.ts";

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
  /** Missing when the case has no questions or a code check failed. */
  grade?: Grade;
}

/** A case with its answers from both prompts. Failed calls leave no run. */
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

/** Few enough for free plans, and saves most of the waiting. */
const CALLS_AT_ONCE = 4;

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

  const collect = async (prompt: string, testCase: TestCase, runs: Run[]) => {
    const { input, facts, checks, questions } = testCase;
    try {
      calls += 1;
      const answer = await writer.ask(fillIn(prompt, input), {
        maxTokens: config.model.max_tokens,
      });
      const run: Run = { answer, problems: findProblems(answer.text, checks) };
      // An answer that already failed isn't worth a call to the grader.
      if (questions.length > 0 && run.problems.length === 0) {
        if (!grader) throw new Error("A case has questions, but no grader");
        calls += 1;
        run.grade = await gradeAnswer(
          grader,
          { input, facts, answer: answer.text, questions },
          { maxTokens: config.grader?.max_tokens },
        );
      }
      runs.push(run);
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      failedCalls.push(error.message);
    }
  };
  // Old and new take turns, so provider trouble hits both alike.
  const tasks = Array.from({ length: config.runs }, () =>
    compared.flatMap((c) => [
      () => collect(oldPrompt, c.testCase, c.old),
      () => collect(newPrompt, c.testCase, c.new),
    ]),
  ).flat();
  await runAll(tasks, CALLS_AT_ONCE);

  const comparable = compared.some((c) => c.old.length > 0 && c.new.length > 0);
  const verdict = decideVerdict(
    compared.map((c) => ({ old: c.old.map(passed), new: c.new.map(passed) })),
    { biggestOkDrop: config.biggest_ok_drop, incomplete: !comparable },
  );
  return { verdict, cases: compared, calls, failedCalls };
}

export function passed(run: Run): boolean {
  return run.problems.length === 0 && run.grade?.passed !== false;
}

/** Puts the input where the prompt says `{{input}}`, or else after the prompt. */
function fillIn(prompt: string, input: string): string {
  const filled = prompt.replaceAll(/\{\{\s*input\s*\}\}/g, () => input);
  return filled === prompt ? `${prompt.trimEnd()}\n\n${input}` : filled;
}

async function runAll(
  tasks: (() => Promise<void>)[],
  atOnce: number,
): Promise<void> {
  const queue = tasks.values();
  await Promise.all(
    Array.from({ length: atOnce }, async () => {
      for (const task of queue) await task();
    }),
  );
}
