/** Runs per case for each side: a single run, and the three in the plan's example. */
const GROUP_SIZES = [1, 3];
export const DROP_LIMIT = 5;

/** How often simple checks would fail a prompt that did not change. */
export interface FalseAlarms {
  runsPerCase: number;
  comparisons: number;
  /** Shares of the comparisons, from 0 to 1. */
  anyDrop: number;
  limitDrop: number;
  largestDropPoints: number;
}

/**
 * Compares the prompt with itself in every possible way: each group of runs
 * plays the old prompt against each group that shares no run with it.
 * `passes` is the number of cases that passed in each run.
 */
export function falseAlarms(passes: number[], cases: number): FalseAlarms[] {
  return GROUP_SIZES.filter((size) => size * 2 <= passes.length).map((size) => {
    const answers = size * cases;
    // Whole numbers of answers, so that rounding can't move a drop past the limit.
    const drops = groups([...passes.keys()], size).flatMap((old) => {
      const others = [...passes.keys()].filter((run) => !old.includes(run));
      return groups(others, size).map(
        (now) => total(old, passes) - total(now, passes),
      );
    });
    const share = (counts: (drop: number) => boolean) =>
      drops.filter(counts).length / drops.length;
    return {
      runsPerCase: size,
      comparisons: drops.length,
      anyDrop: share((drop) => drop > 0),
      limitDrop: share((drop) => drop * 100 >= DROP_LIMIT * answers),
      largestDropPoints:
        (100 * drops.reduce((a, b) => Math.max(a, b), 0)) / answers,
    };
  });
}

function total(runs: number[], passes: number[]): number {
  return runs.reduce((sum, run) => sum + (passes[run] ?? 0), 0);
}

/** Every way to choose `size` of the runs. */
function groups(runs: number[], size: number): number[][] {
  if (size === 0) return [[]];
  return runs.flatMap((run, n) =>
    groups(runs.slice(n + 1), size - 1).map((rest) => [run, ...rest]),
  );
}
