import { MOST_MISSING_SHARE } from "../../src/core/comparison.ts";
import { runUntilClear } from "../../src/core/early-stopping.ts";
import {
  type CaseResults,
  decideVerdict,
  type Looks,
  type Verdict,
} from "../../src/core/verdict.ts";
import { isClearPass } from "../detectable-drop/unchanged-prompt.ts";
import { DROP_LIMIT } from "../noise-test/spread.ts";
import { seededRandom } from "../seeded-random.ts";
import type { SavedRun } from "./saved.ts";
import type { PromptVersion } from "./versions.ts";

/** In points, as in the README's example. */
export const BIGGEST_OK_DROP = 10;
/** The number of cases our docs recommend, to show what a smaller check would do. */
export const SMALLER_CHECK = 50;

/** What a comparison with the original would do to a check, by each rule. */
export interface Outcome {
  verdict: Verdict;
  /** "Fail on any drop" and "fail on a 5-point drop". */
  anyDropFails: boolean;
  limitDropFails: boolean;
}

export interface ComparedVersion extends Outcome {
  version: PromptVersion;
  /** Messages and gradings of the original and this version, without failed tries. */
  calls: number;
  stoppingEarly: { verdict: Verdict; calls: number };
}

/** How often resampled comparisons ended each way, from 0 to 1. */
export interface Rates {
  cases: number;
  fails: number;
  onlyWarns: number;
  anyDrop: number;
  limitDrop: number;
  /** Passes because a drop as big as the limit is unlikely. */
  clearPasses: number;
  /** The same comparisons with `stop_early`. */
  stoppingEarly: {
    fails: number;
    clearPasses: number;
    /** The share of runs it skips, which is about the share of calls. */
    runsSaved: number;
  };
}

/**
 * Whether each answer to one prompt passed, by case and then by run. An answer
 * that is missing or couldn't be graded leaves a gap.
 */
type Grid = (boolean | undefined)[][];

/** Compares every other version with the original, as a check would. */
export async function compareVersions(
  saved: SavedRun,
): Promise<ComparedVersion[]> {
  const [original, ...others] = saved.settings.versions;
  if (!original) return [];
  const old = readGrid(saved, original);
  return Promise.all(
    others.map(async (version) => {
      const now = readGrid(saved, version);
      const { runs } = saved.settings;
      const early = await stopEarly(old, now, runs);
      const callsIn = (upTo: number) =>
        saved.outcomes.filter(
          ({ type, run, version: id }) =>
            type !== "failed" &&
            run <= upTo &&
            (id === original.id || id === version.id),
        ).length;
      return {
        version,
        ...judge(old, now, runs),
        calls: callsIn(runs),
        stoppingEarly: { verdict: early.verdict, calls: callsIn(early.runs) },
      };
    }),
  );
}

/**
 * Repeats a comparison many times on different real answers. The old side is
 * always the original's text, from random runs of the original and its copies.
 * The new side is one other version, or without one, the remaining runs of the
 * original's text, so that every drop is a false alarm. Cases are drawn
 * without putting them back.
 */
export async function resample(
  saved: SavedRun,
  version: PromptVersion | undefined,
  { cases, times }: { cases: number; times: number },
): Promise<Rates> {
  const { versions, runs } = saved.settings;
  const same = versions
    .filter(({ kind }) => kind === "original" || kind === "same")
    .map((each) => readGrid(saved, each));
  const pool: Grid = saved.settings.cases.map((_, n) =>
    same.flatMap((grid) => grid[n] ?? []),
  );
  const other = version && readGrid(saved, version);
  const random = seededRandom(1);
  // Separate, so that shuffling runs for early stopping leaves the draws as they are.
  const randomOrder = seededRandom(2);
  const allRuns = Array.from({ length: same.length * runs }, (_, n) => n);
  const allCases = saved.settings.cases.map((_, n) => n);

  const outcomes: (Outcome & { early: { verdict: Verdict; runs: number } })[] =
    [];
  for (let time = 0; time < times; time++) {
    // Whole runs, so that anything that changed over time stays in the results.
    const order = shuffle(allRuns, random);
    const take = (grid: Grid, wanted: number[], columns: number[]) =>
      wanted.map((n) => columns.map((column) => grid[n]?.[column]));
    const drawn = shuffle(allCases, random).slice(0, cases);
    const old = take(pool, drawn, order.slice(0, runs));
    const now = other
      ? take(other, drawn, shuffle(allRuns.slice(0, runs), randomOrder))
      : take(pool, drawn, order.slice(runs, 2 * runs));
    outcomes.push({
      ...judge(old, now, runs),
      early: await stopEarly(old, now, runs),
    });
  }
  const share = (matches: (outcome: (typeof outcomes)[number]) => boolean) =>
    outcomes.filter(matches).length / times;
  const runsUsed = outcomes.reduce((sum, { early }) => sum + early.runs, 0);
  return {
    cases,
    fails: share(({ verdict }) => verdict.check === "fail"),
    onlyWarns: share(({ verdict }) => isRealButSmall(verdict)),
    anyDrop: share(({ anyDropFails }) => anyDropFails),
    limitDrop: share(({ limitDropFails }) => limitDropFails),
    clearPasses: share(({ verdict }) => isClearPass(verdict)),
    stoppingEarly: {
      fails: share(({ early }) => early.verdict.check === "fail"),
      clearPasses: share(({ early }) => isClearPass(early.verdict)),
      runsSaved: 1 - runsUsed / (times * runs),
    },
  };
}

/** A real drop within the limit, which warns but passes. */
export function isRealButSmall({ verdict, check }: Verdict): boolean {
  return verdict === "No meaningful drop" && check === "warn";
}

/** In percent, of the graded answers. Undefined without any. */
export function passRate(
  saved: SavedRun,
  { id }: PromptVersion,
): number | undefined {
  const graded = saved.outcomes
    .filter((outcome) => outcome.type === "graded")
    .filter(({ version }) => version === id);
  if (graded.length === 0) return undefined;
  return (
    (100 * graded.filter((each) => saved.isPass(each)).length) / graded.length
  );
}

/** The checks that people use today, given a change in points. */
export function simpleRules(change: number) {
  return { anyDropFails: change < 0, limitDropFails: change <= -DROP_LIMIT };
}

function judge(old: Grid, now: Grid, runs: number, looks: Looks = 1): Outcome {
  const cases = pair(old, now);
  const planned = cases.length * runs;
  const missing = (side: "old" | "new") =>
    1 - cases.reduce((sum, c) => sum + c[side].length, 0) / planned;
  const verdict = decideVerdict(cases, {
    biggestOkDrop: BIGGEST_OK_DROP,
    incomplete: Math.max(missing("old"), missing("new")) > MOST_MISSING_SHARE,
    looks,
  });
  return { verdict, ...simpleRules(verdict.numbers?.change ?? 0) };
}

/** What the same answers give when the check can stop early. */
function stopEarly(old: Grid, now: Grid, runs: number) {
  return runUntilClear(
    { runs, stop_early: true },
    (used, looks) =>
      judge(firstRuns(old, used), firstRuns(now, used), used, looks).verdict,
  );
}

function firstRuns(grid: Grid, runs: number): Grid {
  return grid.map((results) => results.slice(0, runs));
}

function pair(old: Grid, now: Grid): CaseResults[] {
  const present = (results: (boolean | undefined)[] = []) =>
    results.filter((result) => result !== undefined);
  return old.map((results, n) => ({
    old: present(results),
    new: present(now[n]),
  }));
}

function readGrid(saved: SavedRun, { id }: PromptVersion): Grid {
  const { cases, runs } = saved.settings;
  return cases.map((hash) =>
    Array.from({ length: runs }, (_, n) => {
      const { graded } = saved.answer({ version: id, run: n + 1, case: hash });
      return graded && saved.isPass(graded);
    }),
  );
}

function shuffle<T>(items: T[], random: () => number): T[] {
  return items
    .map((item) => ({ item, order: random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);
}
