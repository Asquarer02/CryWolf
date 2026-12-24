import { type CaseResults, decideVerdict } from "../../src/core/verdict.ts";
import { seededRandom } from "../seeded-random.ts";

const RUNS = [1, 3, 5];
const CASES = [10, 20, 30, 50, 100, 200];

/** Both kinds of test set pass about 90% of the time. */
const testSets: Record<string, (random: () => number) => number> = {
  "Mostly steady cases (70% always pass, the rest vary)": (random) => {
    const kind = random();
    if (kind < 0.7) return 1;
    return kind < 0.95 ? 0.5 + random() / 2 : random() / 2;
  },
  "Every case passes 90% of the time": () => 0.9,
};

/** Prints the tables in docs/statistics.md, from `trials` simulations a cell. */
export function printDetectableDrops({
  trials,
  log,
}: {
  trials: number;
  log: (line: string) => void;
}): void {
  const random = seededRandom(1);
  for (const [name, passChance] of Object.entries(testSets)) {
    log(`\n${name}\n`);
    log("| Cases | 1 run | 3 runs | 5 runs | Clear pass, 3 runs |");
    log("| ----: | ----: | -----: | -----: | -----------------: |");
    for (const cases of CASES) {
      const cells = RUNS.map((runs) =>
        measure(trials, () =>
          Array.from({ length: cases }, () =>
            unchangedCase(random, runs, passChance(random)),
          ),
        ),
      );
      const drops = cells.map(({ drop }) => drop);
      log(`| ${[cases, ...drops, cells[1]?.clearPass].join(" | ")} |`);
    }
  }
}

/** Compares unchanged prompts and reports what the verdict says about them. */
function measure(trials: number, simulate: () => CaseResults[]) {
  const drops: number[] = [];
  let clearPasses = 0;
  for (let trial = 0; trial < trials; trial++) {
    const { verdict, check, numbers } = decideVerdict(simulate(), {
      biggestOkDrop: 10,
    });
    drops.push(numbers?.smallestDetectableDrop ?? 100);
    if (verdict === "No meaningful drop" && check === "pass") clearPasses++;
  }
  const average = drops.reduce((sum, drop) => sum + drop, 0) / trials;
  return {
    drop: average.toFixed(0),
    clearPass: `${((100 * clearPasses) / trials).toFixed(0)}%`,
  };
}

function unchangedCase(
  random: () => number,
  runs: number,
  passChance: number,
): CaseResults {
  const results = () =>
    Array.from({ length: runs }, () => random() < passChance);
  return { old: results(), new: results() };
}
