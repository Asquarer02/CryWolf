import { decideVerdict } from "../../src/core/verdict.ts";
import { DROP_LIMIT } from "../noise-test/spread.ts";
import { seededRandom } from "../seeded-random.ts";
import { BIGGEST_OK_DROP, isRealButSmall, simpleRules } from "./analysis.ts";

const RUNS = 3;
/**
 * The chance that each case passes, of ten kinds of case. "Middling" is how
 * often the noise test's cases got a yes to "says what changed" and "invents
 * nothing", out of 10 runs. The other two are the prompts of docs/statistics.md, with the
 * steady one rounded to ten kinds.
 */
const PROMPTS = {
  "Steady (passes 90%)": [1, 1, 1, 1, 1, 1, 1, 0.8, 0.7, 0.5],
  "Middling (passes 73%)": [1, 1, 1, 0.9, 0.7, 0.7, 0.6, 0.6, 0.5, 0.3],
  "Unsteady (passes 45%)": [0.8, 0.8, 0.6, 0.5, 0.4, 0.4, 0.4, 0.4, 0.2, 0],
};

/** How each version changes a case's chance of passing. */
const CHANGES: Record<
  string,
  (chance: number, mean: number, random: () => number) => number
> = {
  "Nothing changed": (chance) => chance,
  "26% of cases break": (chance, _, random) => (random() < 0.26 ? 0 : chance),
  "10 points, spread evenly": (chance, mean) => chance * (1 - 0.1 / mean),
};

/** Prints how often a check would notice breaks, before anything has run. */
export function printPower({
  trials,
  sizes,
  log,
}: {
  trials: number;
  sizes: number[];
  log: (line: string) => void;
}): void {
  log(
    `| Prompt | Cases | Change | Real drop | Fails | Any drop | ${DROP_LIMIT}-point drop |`,
  );
  log("| --- | ---: | --- | ---: | ---: | ---: | ---: |");
  for (const [prompt, kinds] of Object.entries(PROMPTS)) {
    const mean = kinds.reduce((sum, chance) => sum + chance, 0) / kinds.length;
    for (const cases of sizes) {
      for (const [change, apply] of Object.entries(CHANGES)) {
        const random = seededRandom(1);
        const answers = (chance: number) =>
          Array.from({ length: RUNS }, () => random() < chance);
        const counts = { real: 0, fails: 0, anyDrop: 0, limitDrop: 0 };
        for (let trial = 0; trial < trials; trial += 1) {
          const verdict = decideVerdict(
            Array.from({ length: cases }, () => {
              const chance = kinds[Math.floor(random() * kinds.length)] ?? 0;
              return {
                old: answers(chance),
                new: answers(apply(chance, mean, random)),
              };
            }),
            { biggestOkDrop: BIGGEST_OK_DROP },
          );
          const simple = simpleRules(verdict.numbers?.change ?? 0);
          const fails = verdict.check === "fail";
          counts.fails += Number(fails);
          counts.real += Number(fails || isRealButSmall(verdict));
          counts.anyDrop += Number(simple.anyDropFails);
          counts.limitDrop += Number(simple.limitDropFails);
        }
        const shares = Object.values(counts).map(
          (n) => `${((100 * n) / trials).toFixed(0)}%`,
        );
        log(`| ${[prompt, cases, change, ...shares].join(" | ")} |`);
      }
    }
  }
}
