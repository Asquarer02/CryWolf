import { expect, test } from "vitest";
import { simulateAnswers } from "../lab/detectable-drop/unchanged-prompt.ts";
import { printEarlyStopping } from "../lab/early-stopping/early-stopping.ts";
import { replayWithEarlyStopping } from "../lab/early-stopping/replay.ts";
import { seededRandom } from "../lab/seeded-random.ts";
import type { CaseResults } from "../src/core/verdict.ts";

const settings = { runs: 3, biggestOkDrop: 10 };

test("a replay stops at the first clear look and ignores the later runs", async () => {
  // Every case breaks in the first run, and recovers in the other two.
  const results: CaseResults[] = Array.from({ length: 7 }, () => ({
    old: [true, true, true],
    new: [false, true, true],
  }));

  const replay = await replayWithEarlyStopping(results, settings);

  expect(replay.runs).toBe(1);
  expect(replay.verdict.numbers?.change).toBe(-100);
});

test("a replay that never gets clear ends after the last run", async () => {
  // Six cases going the same way are enough for one look, but not for three.
  const results: CaseResults[] = Array.from({ length: 6 }, () => ({
    old: [true, true, true],
    new: [false, false, false],
  }));

  const replay = await replayWithEarlyStopping(results, settings);

  expect(replay.runs).toBe(3);
  expect(replay.verdict.verdict).toBe("Not enough tests");
});

test.each([
  { cases: 8, trials: 1000 },
  { cases: 100, trials: 400 },
])(
  "with $cases cases and equal prompts, three looks call a change real at most 5% of the time",
  async ({ cases, trials }) => {
    const random = seededRandom(cases);

    let falseAlarms = 0;
    for (let trial = 0; trial < trials; trial++) {
      const results = simulateAnswers(
        { prompt: "unsteady", cases, runs: 3 },
        random,
      );
      // With a limit of 0, any look that calls a change real stops the check.
      const { verdict } = await replayWithEarlyStopping(results, {
        runs: 3,
        biggestOkDrop: 0,
      });
      if (["Worse", "Better"].includes(verdict.verdict)) falseAlarms++;
    }

    // Three looks at 5% each would reach about 8% with 100 cases.
    expect(falseAlarms / trials).toBeLessThanOrEqual(0.05);
  },
  60_000,
);

test("prints that a collapse is still caught, with fewer calls", async () => {
  const lines: string[] = [];

  await printEarlyStopping({ trials: 3, log: (line) => lines.push(line) });

  const collapse = lines.find((line) => line.startsWith("| 100 | 40 |"));
  expect(collapse).toBe("| 100 | 40 | Worse | 100% | 100% | 67% |");
});
