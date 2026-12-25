import { parseArgs } from "node:util";
import { type Judged, runResults } from "./core/answers.ts";
import { MOST_MISSING_SHARE } from "./core/comparison.ts";
import { ConfigError } from "./core/config.ts";
import {
  decideVerdict,
  mean,
  type RunResult,
  type Verdict,
} from "./core/verdict.ts";
import {
  failedJudges,
  judgeRow,
  MARKS_JUDGE_ERRORS,
  type PromptfooResults,
  type PromptfooTest,
  parsePromptfoo,
  type Row,
  whyLost,
} from "./promptfoo-results.ts";
import { readText } from "./read-text.ts";
import { oneLine, shorten } from "./untrusted-text.ts";
import {
  counted,
  countPassed,
  detectableDrop,
  difference,
  explain,
  percent,
  trustedNumbers,
} from "./verdict-text.ts";

export const USAGE =
  "crywolf promptfoo <old results> <new results> [--biggest-ok-drop 10]";

type Log = (line: string) => void;

/** Compares two results files from Promptfoo. Makes no model calls. */
export async function judgePromptfoo(
  args: string[],
  log: Log,
): Promise<Verdict["check"]> {
  const { values, positionals } = parseArgs({
    args,
    options: { "biggest-ok-drop": { type: "string", default: "10" } },
    allowPositionals: true,
  });
  const [oldFile, newFile, ...others] = positionals;
  if (!oldFile || !newFile || others.length > 0) {
    throw new ConfigError(`Name two results files: ${USAGE}`);
  }
  const limit = parseLimit(values["biggest-ok-drop"]);

  const old = parsePromptfoo(await readText(oldFile), oldFile);
  const now = parsePromptfoo(await readText(newFile), newFile);
  if (old.provider !== now.provider) {
    throw new ConfigError(
      `${oldFile} has answers from ${clean(old.provider)}, but ${newFile} has them from ${clean(now.provider)}. Compare prompts with the same model.`,
    );
  }
  const shared = [...now.tests].flatMap(([key, test]): SharedTest[] => {
    const same = old.tests.get(key);
    return same ? [{ name: test.name, old: same, new: test }] : [];
  });
  if (shared.length === 0) {
    throw new ConfigError(
      `${oldFile} and ${newFile} have no test in common. A test is the same if its vars, assertions, threshold and options are.`,
    );
  }
  const { verdict, before, after, repeats, planned } = compare(shared, limit);

  log(`${verdict.verdict}: ${explain(verdict, limit)}`);
  const numbers = trustedNumbers(verdict);
  if (numbers) {
    log(`
  Old prompt passed: ${percent(numbers.oldPassRate)}
  New prompt passed: ${percent(numbers.newPassRate)}
  Difference: ${difference(numbers, limit)}
  Smallest drop this comparison can detect: ${detectableDrop(numbers)}`);
  }
  log(
    `\nTests in both files: ${shared.length}, run up to ${counted(repeats, "time")} each.`,
  );
  if (numbers) describeChanges(shared, before, after, log);
  describeUnshared(oldFile, old, now, log);
  describeUnshared(newFile, now, old, log);
  describeLosses(oldFile, before.lost, planned, log);
  describeLosses(newFile, after.lost, planned, log);
  if (old.providerSettings !== now.providerSettings) {
    log(
      "\nWARNING: the providers in the two Promptfoo configs differ, so the prompt may not be the only thing that changed.",
    );
  }
  if (!old.marksJudgeErrors) warnAboutJudgeErrors(oldFile, log);
  if (!now.marksJudgeErrors) warnAboutJudgeErrors(newFile, log);
  return verdict.check;
}

function parseLimit(text: string): number {
  const limit = text.trim() === "" ? Number.NaN : Number(text);
  if (limit >= 0 && limit <= 100) return limit;
  throw new ConfigError("--biggest-ok-drop must be a number from 0 to 100");
}

/** A test that both files have. */
interface SharedTest {
  name: string;
  old: PromptfooTest;
  new: PromptfooTest;
}

function compare(tests: SharedTest[], limit: number) {
  const old = tests.map((test) => test.old.rows);
  const now = tests.map((test) => test.new.rows);
  const judges = failedJudges([...old, ...now].flat());
  // Both files should have as many results, so any that one lacks are missing.
  const repeats = tests.map((_, n) =>
    Math.max(old[n]?.length ?? 0, now[n]?.length ?? 0),
  );
  const planned = repeats.reduce((sum, count) => sum + count, 0);
  const before = judgeSide(old, judges, planned);
  const after = judgeSide(now, judges, planned);
  const verdict = decideVerdict(
    tests.map((_, n) => ({
      old: before.results?.[n] ?? [],
      new: after.results?.[n] ?? [],
    })),
    {
      biggestOkDrop: limit,
      incomplete: [before, after].some(
        ({ results, lost }) =>
          !results || lost.length / planned > MOST_MISSING_SHARE,
      ),
    },
  );
  return { verdict, before, after, planned, repeats: Math.max(...repeats) };
}

interface Side {
  /** The answers to each test that came. */
  runs: Judged[][];
  /** Undefined when nothing is known about the answers that need a grader. */
  results: RunResult[][] | undefined;
  /** Why each answer is missing or could not be graded. */
  lost: string[];
}

function judgeSide(tests: Row[][], judges: Set<string>, planned: number): Side {
  const lost: string[] = [];
  const runs = tests.map((rows) =>
    rows.flatMap((row) => {
      const run = judgeRow(row, judges);
      if (!run || run.grade === "failed") {
        lost.push(whyLost(row));
      }
      return run ?? [];
    }),
  );
  const absent = planned - tests.flat().length;
  lost.push(...Array(absent).fill("not in the file"));
  return { runs, results: runResults(runs), lost };
}

/** The biggest drops first, then the gains. */
function describeChanges(
  tests: SharedTest[],
  before: Side,
  after: Side,
  log: Log,
): void {
  const passShare = ({ results }: Side, n: number) =>
    mean((results?.[n] ?? []).map(Number));
  const changed = tests
    .map(({ name }, n) => ({
      line: `  ${clean(name)}: passed ${countPassed(before.runs[n] ?? [])} before, ${countPassed(after.runs[n] ?? [])} now`,
      change: passShare(after, n) - passShare(before, n),
    }))
    // A test with no answers on one side has no change to show.
    .filter(({ change }) => Math.abs(change) > 1e-9)
    .sort((a, b) => a.change - b.change);
  if (changed.length === 0) {
    log("\nNo test changed.");
    return;
  }
  log(
    `\n${changed.length} of ${counted(tests.length, "test")} changed:\n${changed.map(({ line }) => line).join("\n")}`,
  );
}

function describeUnshared(
  file: string,
  { tests }: PromptfooResults,
  other: PromptfooResults,
  log: Log,
): void {
  const unshared = [...tests].filter(([key]) => !other.tests.has(key));
  if (unshared.length === 0) return;
  const verbs = unshared.length === 1 ? ["is", "was"] : ["are", "were"];
  log(
    `\n${counted(unshared.length, "test")} ${verbs[0]} only in ${file} and ${verbs[1]} left out:`,
  );
  for (const [, { name }] of unshared) log(`  ${clean(name)}`);
}

function warnAboutJudgeErrors(file: string, log: Log): void {
  log(
    `\nWARNING: ${file} was made by a Promptfoo older than ${MARKS_JUDGE_ERRORS}, which doesn't mark the errors of a model that grades, such as in llm-rubric. If any of its calls failed, those answers count as failed here.`,
  );
}

function describeLosses(
  file: string,
  lost: string[],
  planned: number,
  log: Log,
): void {
  if (lost.length === 0) return;
  log(
    `\n${file}: ${lost.length} of ${planned} answers are missing or could not be graded. None of them counts as a failed answer.`,
  );
  for (const [reason, all] of Map.groupBy(lost, clean)) {
    log(`  ${counted(all.length, "time")}: ${reason}`);
  }
}

const LONGEST_TEXT = 200;

/** Text from the files can hold a model's words, so it must not control the terminal. */
function clean(text: string): string {
  return shorten(oneLine(text), LONGEST_TEXT);
}
