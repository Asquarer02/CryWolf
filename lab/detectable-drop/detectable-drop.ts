import { type CaseResults, decideVerdict } from "../../src/core/verdict.ts";
import { seededRandom } from "../seeded-random.ts";

const RUNS = [1, 3, 5];
const CASES = [10, 20, 30, 50, 100, 150, 200];

/** How many of its 10 runs each case passed in lab/noise-test/note.md. */
const NOISE_TEST_PASSES = [4, 4, 2, 8, 8, 6, 4, 0, 4, 5];

/** For each kind of prompt, the chance that a randomly drawn case passes. */
const prompts: Record<string, (random: () => number) => number> = {
  "Steady prompt (passes about 90%; 70% of cases always pass)": (random) => {
    const kind = random();
    if (kind < 0.7) return 1;
    return kind < 0.95 ? 0.5 + random() / 2 : random() / 2;
  },
  "Unsteady prompt (cases like those in the noise test, which passed 45%)": (
    random,
  ) => {
    const drawn = Math.floor(random() * NOISE_TEST_PASSES.length);
    return (NOISE_TEST_PASSES[drawn] ?? 0) / 10;
  },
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
  for (const [name, passChance] of Object.entries(prompts)) {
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
    drops.push(numbers?.smallestDetectableDrop ?? Number.POSITIVE_INFINITY);
    if (verdict === "No meaningful drop" && check === "pass") clearPasses++;
  }
  const typical =
    drops.sort((a, b) => a - b)[Math.floor(trials / 2)] ??
    Number.POSITIVE_INFINITY;
  return {
    drop: Number.isFinite(typical) ? typical.toFixed(0) : "none",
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
