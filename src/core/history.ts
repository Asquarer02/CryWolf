import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as z from "zod";
import { shorten } from "../untrusted-text.ts";
import { passed, type Run } from "./answers.ts";
import {
  type Config,
  ConfigError,
  graderInUse,
  type TestCase,
} from "./config.ts";

import { mean } from "./verdict.ts";

const LONGEST_TEXT = 1000;

/** One answer to a case, kept to show what a flipping case looks like. */
const exampleSchema = z.object({
  text: z.string(),
  /** What was wrong with it. Empty if it passed. */
  problems: z.array(z.string()),
  /** The questions that got a no. */
  questions: z.array(z.string()),
});

const scoreSchema = z.object({
  /** When these answers became the ones of the main branch. */
  at: z.iso.datetime(),
  /** When the answers were made. It tells them apart from others. */
  savedAt: z.iso.datetime(),
  commit: z.string(),
  /** Hashes, to notice a change. */
  promptHash: z.string(),
  settingsHash: z.string(),
  /** The names the provider returned, or the configured name if it gave none. */
  writers: z.array(z.string()),
  /** The last one used, if every answer had already failed its code checks. */
  graders: z.array(z.string()),
  /** By case id. */
  cases: z.record(
    z.string(),
    z.object({ passed: z.number(), runs: z.number() }),
  ),
});

const promptSchema = z.object({
  /** The path of the prompt itself. */
  prompt: z.string(),
  /** Oldest first. */
  scores: z.array(scoreSchema),
  /** The cases of the newest score, in the order of their file. */
  cases: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      /** The newest of each kind. */
      passed: exampleSchema.optional(),
      failed: exampleSchema.optional(),
    }),
  ),
});

const historySchema = z.object({
  version: z.literal(1),
  /** By config file. */
  prompts: z.record(z.string(), promptSchema),
});

export type Example = z.infer<typeof exampleSchema>;
export type Score = z.infer<typeof scoreSchema>;
export type PromptHistory = z.infer<typeof promptSchema>;
export type History = z.infer<typeof historySchema>;

export const NO_HISTORY: History = { version: 1, prompts: {} };

/** Rejects a damaged history, because saving over it would lose old scores. */
export function parseHistory(text: string, file: string): History {
  try {
    return historySchema.parse(JSON.parse(text));
  } catch {
    throw new ConfigError(
      `${file} is damaged or comes from a newer CryWolf, so it was left alone. Restore an earlier version of it, or delete it to start again.`,
    );
  }
}

/** The saved answers of a prompt, and what they were made with. */
export interface NewAnswers {
  config: Config;
  cases: TestCase[];
  prompt: string;
  commit: string;
  /** The runs of each case, in the order of the cases. */
  runs: Run[][];
  savedAt: Date;
}

/** Undefined when these answers can't give a new score. */
export function addScore(
  earlier: PromptHistory | undefined,
  { config, cases, prompt, commit, runs, savedAt }: NewAnswers,
  now: Date,
): PromptHistory | undefined {
  const newest = earlier?.scores.at(-1);
  const ids = caseIds(cases);
  const all = runs.flat();
  const usedGraders = names(
    all.flatMap(({ grade }) =>
      grade && grade !== "failed"
        ? [grade.reply.model ?? config.grader?.name ?? ""]
        : [],
    ),
  );
  const grader = graderInUse(config, cases);
  // Undoing a change to a prompt brings back answers that are older than the
  // newest score. They count from now on.
  const isNewer = !newest || savedAt.toISOString() > newest.at;

  const score: Score = {
    at: (isNewer ? savedAt : now).toISOString(),
    savedAt: savedAt.toISOString(),
    commit,
    promptHash: hash(prompt),
    settingsHash: hash(JSON.stringify([config.model, grader, config.runs])),
    writers: names(all.map((run) => run.answer.model ?? config.model.name)),
    graders:
      grader && usedGraders.length === 0
        ? (newest?.graders ?? [])
        : usedGraders,
    cases: Object.fromEntries(
      ids.map((id, n) => [
        id,
        {
          passed: runs[n]?.filter(passed).length ?? 0,
          runs: runs[n]?.length ?? 0,
        },
      ]),
    ),
  };
  if (newest && score.savedAt <= newest.savedAt) {
    const change = changeBetween(newest, score);
    // The same answers, or older ones for the same thing. The newer ones may
    // have been lost from the cache.
    if (!change.prompt && !change.settings && !change.cases) return undefined;
  }
  return {
    prompt: config.prompt,
    scores: [...(earlier?.scores ?? []), score],
    cases: cases.map((testCase, n) => {
      const id = ids[n] as string;
      const known = earlier?.cases.find((c) => c.id === id);
      const newestOf = (wanted: boolean) => {
        const run = runs[n]?.find((each) => passed(each) === wanted);
        return run && toExample(testCase, run);
      };
      return {
        id,
        name: shorten(testCase.name ?? testCase.input, 200),
        passed: newestOf(true) ?? known?.passed,
        failed: newestOf(false) ?? known?.failed,
      };
    }),
  };
}

/** The average of the cases' pass rates, in percent, as in the verdict. */
export function passRate({ cases }: Score): number {
  return (
    100 * mean(Object.values(cases).map(({ passed, runs }) => passed / runs))
  );
}

/** What is different from the score before it. */
export interface Change {
  /** The names before and after, or undefined if they stayed the same. */
  writers: [string[], string[]] | undefined;
  graders: [string[], string[]] | undefined;
  prompt: boolean;
  /** The runs per case, or anything in the config about the models. */
  settings: boolean;
  /** Scores of other cases can't be compared. */
  cases: boolean;
}

export function changeBetween(before: Score, after: Score): Change {
  const changed = (
    a: string[],
    b: string[],
  ): [string[], string[]] | undefined =>
    a.join("\n") === b.join("\n") ? undefined : [a, b];
  return {
    writers: changed(before.writers, after.writers),
    // Without a grader on one side, none was replaced.
    graders:
      before.graders.length > 0 && after.graders.length > 0
        ? changed(before.graders, after.graders)
        : undefined,
    prompt: before.promptHash !== after.promptHash,
    settings: before.settingsHash !== after.settingsHash,
    cases: !isDeepStrictEqual(
      new Set(Object.keys(before.cases)),
      new Set(Object.keys(after.cases)),
    ),
  };
}

export interface FlippingCase {
  case: PromptHistory["cases"][number];
  /** How often its result differs from the one before. */
  flips: number;
  /** The flips where the prompt, the models and the settings stayed the same. */
  unexplained: number;
  /** The scores where some of its runs passed and some failed. */
  mixed: number;
  /** One for each score. Undefined where the case didn't exist yet. */
  results: (Score["cases"][string] | undefined)[];
}

/**
 * The current cases that don't always give the same result, those that flip
 * most often first. A case passes a score if most of its runs do. At exactly
 * half, it keeps the result it had.
 */
export function flippingCases(
  cases: PromptHistory["cases"],
  scores: Score[],
): FlippingCase[] {
  return cases
    .map((each) => {
      const results = scores.map((score) => score.cases[each.id]);
      let flips = 0;
      let unexplained = 0;
      let last: { passed: boolean; score: Score } | undefined;
      for (const [n, result] of results.entries()) {
        const score = scores[n];
        if (!result || !score) continue;
        const share = result.passed / result.runs;
        if (share === 0.5) continue;
        const isPass = share > 0.5;
        if (last && last.passed !== isPass) {
          flips += 1;
          const change = changeBetween(last.score, score);
          const { prompt, writers, graders, settings } = change;
          if (!prompt && !writers && !graders && !settings) unexplained += 1;
        }
        last = { passed: isPass, score };
      }
      const mixed = results.filter(
        (r) => r && r.passed > 0 && r.passed < r.runs,
      ).length;
      return { case: each, flips, unexplained, mixed, results };
    })
    .filter(({ flips, mixed }) => flips + mixed > 0)
    .sort((a, b) => b.flips - a.flips || b.mixed - a.mixed);
}

/**
 * A case keeps its id as long as nothing that can change its result does. Only
 * its name can change. A copy of a case gets an id of its own.
 */
function caseIds(cases: TestCase[]): string[] {
  const copies = new Map<string, number>();
  return cases.map(({ name: _, ...what }) => {
    const id = hash(JSON.stringify(what));
    const copy = (copies.get(id) ?? 0) + 1;
    copies.set(id, copy);
    return copy === 1 ? id : `${id}-${copy}`;
  });
}

function toExample({ questions }: TestCase, { answer, problems, grade }: Run) {
  const answers = grade && grade !== "failed" ? grade.answers : [];
  return {
    text: shorten(answer.text, LONGEST_TEXT),
    problems,
    questions: questions.filter((_, n) => answers[n] === false),
  };
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function names(all: string[]): string[] {
  return [...new Set(all)].sort();
}
