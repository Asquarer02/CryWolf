import type { Run } from "../../src/core/answers.ts";
import { RERUN_CASES } from "../../src/core/plan.ts";
import { passesDiffer } from "../../src/core/saved-answers.ts";
import { type PromptKind, passChances } from "./unchanged-prompt.ts";

/** How often each case passes now, compared with when its answers were saved. */
const MODELS_NOW = {
  "Is unchanged": 1,
  "Passes half as often": 0.5,
  "Fails every case": 0,
};
const RUNS = 3;

/** Prints how often a changed model is noticed, as in docs/statistics.md. */
export function printModelChanges(
  trials: number,
  random: () => number,
  log: (line: string) => void,
): void {
  log("\nSaved answers made again, 3 runs\n");
  log("| The model now | Steady prompt | Unsteady prompt |");
  log("| ------------- | ------------: | --------------: |");
  for (const [name, factor] of Object.entries(MODELS_NOW)) {
    const cells = (["steady", "unsteady"] as const).map((prompt) => {
      const noticed = Array.from({ length: trials }, () =>
        isNoticed(prompt, factor, random),
      ).filter(Boolean).length;
      return `${((100 * noticed) / trials).toFixed(1)}%`;
    });
    log(`| ${[name, ...cells].join(" | ")} |`);
  }
}

function isNoticed(
  prompt: PromptKind,
  factor: number,
  random: () => number,
): boolean {
  return passesDiffer(
    Array.from({ length: RERUN_CASES }, () => {
      const passChance = passChances[prompt](random);
      return {
        saved: Array.from({ length: RUNS }, () => run(random() < passChance)),
        now: run(random() < passChance * factor),
      };
    }),
  );
}

function run(passes: boolean): Run {
  return {
    answer: {
      text: "",
      model: null,
      tokens: null,
      responseTimeMs: 0,
      finishReason: null,
      attempts: 1,
      limits: {},
    },
    problems: passes ? [] : ["fails"],
  };
}
