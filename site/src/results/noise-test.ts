import results from "../../../lab/noise-test/results.json" with {
  type: "json",
};
import { falseAlarms } from "../../../lab/noise-test/spread.ts";

const { runs, cases } = results.settings;

export interface NoiseRun {
  /** Whether each case passed, in the same order in every run. */
  passed: boolean[];
  /** In percent. */
  score: number;
}

/** The noise test: one prompt that never changed, run again and again. */
export const noiseRuns = Array.from({ length: runs }, (_, n): NoiseRun => {
  const passed = cases.map((hash) =>
    results.answers.some(
      (answer) =>
        answer.run === n + 1 && answer.case === hash && answer.grade.passed,
    ),
  );
  return {
    passed,
    score: (100 * passed.filter(Boolean).length) / cases.length,
  };
});

const scores = noiseRuns.map(({ score }) => score);
export const lowestScore = Math.min(...scores);
export const highestScore = Math.max(...scores);
export const averageScore = scores.reduce((a, b) => a + b, 0) / scores.length;

/** Cases that passed in some runs and failed in others. */
export const flippedCases = cases.filter((_, n) => {
  const passes = noiseRuns.filter(({ passed }) => passed[n]).length;
  return passes > 0 && passes < runs;
}).length;

/** How often simple alarms would blame the unchanged prompt. */
export const alarms = falseAlarms(
  noiseRuns.map(({ passed }) => passed.filter(Boolean).length),
  cases.length,
);

export const noiseTestDate = longDate(results.startedAt);

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
