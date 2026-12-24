import { seededRandom } from "../seeded-random.ts";
import { printModelChanges } from "./model-change.ts";
import {
  compareUnchanged,
  isClearPass,
  type PromptKind,
  type Setup,
  typicalDetectableDrop,
} from "./unchanged-prompt.ts";

const RUNS = [1, 3, 5];
const CASES = [10, 20, 30, 50, 100, 150, 200];

const names: Record<PromptKind, string> = {
  steady: "Steady prompt (passes about 90%; 70% of cases always pass)",
  unsteady:
    "Unsteady prompt (cases like those in the noise test, which passed 45%)",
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
  for (const prompt of ["steady", "unsteady"] as const) {
    log(`\n${names[prompt]}\n`);
    log("| Cases | 1 run | 3 runs | 5 runs | Clear pass, 3 runs |");
    log("| ----: | ----: | -----: | -----: | -----------------: |");
    for (const cases of CASES) {
      const cells = RUNS.map((runs) =>
        measure(trials, { prompt, cases, runs, biggestOkDrop: 10 }, random),
      );
      const drops = cells.map(({ drop }) => drop);
      log(`| ${[cases, ...drops, cells[1]?.clearPass].join(" | ")} |`);
    }
  }
  // Far cheaper to simulate than a verdict, and small shares need more trials.
  printModelChanges(500 * trials, random, log);
}

/** Compares unchanged prompts and reports what the verdict says about them. */
function measure(trials: number, setup: Setup, random: () => number) {
  const verdicts = Array.from({ length: trials }, () =>
    compareUnchanged(setup, random),
  );
  const clearPasses = verdicts.filter(isClearPass).length;
  return {
    drop: typicalDetectableDrop(verdicts)?.toFixed(0) ?? "none",
    clearPass: `${((100 * clearPasses) / trials).toFixed(0)}%`,
  };
}
