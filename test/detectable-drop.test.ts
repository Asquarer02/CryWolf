import { expect, test } from "vitest";
import { printDetectableDrops } from "../lab/detectable-drop/detectable-drop.ts";
import { NOISE_TEST_PASSES } from "../lab/detectable-drop/unchanged-prompt.ts";
import noiseTest from "../lab/noise-test/results.json" with { type: "json" };

test("prints how the detectable drop shrinks as cases are added", () => {
  const lines: string[] = [];

  printDetectableDrops({ trials: 3, log: (line) => lines.push(line) });

  const rows = lines
    .filter((line) => /^\| \d/.test(line))
    .map((line) => line.split("|").map((cell) => Number.parseFloat(cell)))
    .map(([, cases, , threeRuns]) => ({ cases, threeRuns }));
  const steady = rows.slice(0, rows.length / 2);
  expect(steady.map(({ cases }) => cases)).toEqual([
    10, 20, 30, 50, 100, 150, 200,
  ]);
  const drops = steady.map(({ threeRuns }) => threeRuns);
  expect(drops).toEqual(drops.toSorted((a, b) => Number(b) - Number(a)));
  // No drop below six cases in ten can be seen with ten cases.
  expect(drops[0]).toBeGreaterThan(50);
});

test("prints that a model that fails everything is noticed, and an unchanged one hardly ever", () => {
  const lines: string[] = [];

  printDetectableDrops({ trials: 3, log: (line) => lines.push(line) });

  const steady = (name: string) =>
    Number.parseFloat(
      lines.find((line) => line.startsWith(`| ${name}`))?.split("|")[2] ?? "",
    );
  expect(steady("Is unchanged")).toBeLessThan(5);
  expect(steady("Fails every case")).toBeGreaterThan(95);
});

test("the unsteady prompt matches the noise test's results", () => {
  const { answers, settings } = noiseTest;
  const passes = settings.cases.map(
    (hash) =>
      answers.filter((answer) => answer.case === hash && answer.grade.passed)
        .length,
  );

  expect(NOISE_TEST_PASSES).toEqual(passes);
});
