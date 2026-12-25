import { decideVerdict, type Verdict } from "../../src/core/verdict.ts";
import {
  isClearPass,
  type PromptKind,
  simulateAnswers,
} from "../detectable-drop/unchanged-prompt.ts";
import { seededRandom } from "../seeded-random.ts";
import { replayWithEarlyStopping } from "./replay.ts";

const RUNS = 3;
const BIGGEST_OK_DROP = 10;
const CASES = [50, 100];
const TRUE_DROPS = [0, 5, 10, 20, 40];

/** `passRate` is how often each kind passes on average, from 0 to 1. */
const prompts: { kind: PromptKind; name: string; passRate: number }[] = [
  { kind: "steady", name: "Steady prompt", passRate: 0.9 },
  { kind: "unsteady", name: "Unsteady prompt", passRate: 0.45 },
];

/** Prints the tables in docs/statistics.md, from `trials` simulations a row. */
export async function printEarlyStopping({
  trials,
  log,
}: {
  trials: number;
  log: (line: string) => void;
}): Promise<void> {
  for (const { kind, name, passRate } of prompts) {
    const random = seededRandom(1);
    log(`\n${name}\n`);
    log(
      "| Cases | True drop | Right verdict | All 3 runs | Stopping early | Calls saved |",
    );
    log(
      "| ----: | --------: | ------------- | ---------: | -------------: | ----------: |",
    );
    for (const cases of CASES) {
      for (const drop of TRUE_DROPS) {
        const right = rightVerdict(drop);
        let always = 0;
        let early = 0;
        let runs = 0;
        for (let trial = 0; trial < trials; trial++) {
          const results = simulateAnswers(
            {
              prompt: kind,
              cases,
              runs: RUNS,
              broken: drop / 100 / passRate,
            },
            random,
          );
          const settings = { runs: RUNS, biggestOkDrop: BIGGEST_OK_DROP };
          const stopped = await replayWithEarlyStopping(results, settings);
          if (right.matches(decideVerdict(results, settings))) always++;
          if (right.matches(stopped.verdict)) early++;
          runs += stopped.runs;
        }
        const row = [
          cases,
          drop,
          right.name,
          percent(always / trials),
          percent(early / trials),
          percent(1 - runs / (trials * RUNS)),
        ];
        log(`| ${row.join(" | ")} |`);
      }
    }
  }
}

/** What a check should say about a true drop of this size. */
function rightVerdict(drop: number): {
  name: string;
  matches: (verdict: Verdict) => boolean;
} {
  if (drop === 0) return { name: "Clear pass", matches: isClearPass };
  const isWorse = ({ verdict }: Verdict) => verdict === "Worse";
  return drop < BIGGEST_OK_DROP
    ? { name: "Not Worse", matches: (verdict) => !isWorse(verdict) }
    : { name: "Worse", matches: isWorse };
}

function percent(share: number): string {
  return `${(100 * share).toFixed(0)}%`;
}
