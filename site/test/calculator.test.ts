import { expect, test } from "vitest";
import {
  casesNeeded,
  checkSetup,
  detectableDrops,
} from "../src/calculator/calculate.ts";

// Expected values come from the tables in docs/statistics.md.

test("says what a setup would notice and how an unchanged prompt fares", () => {
  const steady = checkSetup({
    prompt: "steady",
    cases: 50,
    runs: 3,
    biggestOkDrop: 10,
  });

  expect(steady.detectableDrop).toBeGreaterThanOrEqual(15);
  expect(steady.detectableDrop).toBeLessThanOrEqual(17);
  expect(steady.unchanged.clearPass).toBeGreaterThan(0.66);
  expect(steady.unchanged.clearPass).toBeLessThan(0.86);
  expect(steady.unchanged.wronglyReal).toBeLessThan(0.1);
});

test("finds how many cases are needed to notice a drop", () => {
  const steady = [...detectableDrops({ prompt: "steady", runs: 3 })];
  const unsteady = [...detectableDrops({ prompt: "unsteady", runs: 3 })];

  expect(casesNeeded(steady, 10)).toBe(100);
  expect(casesNeeded(unsteady, 10)).toBe(150);
  expect(casesNeeded(unsteady, 1)).toBeNull();
}, 30_000);

test("says when no drop can be noticed", () => {
  const { detectableDrop } = checkSetup(
    { prompt: "unsteady", cases: 10, runs: 1, biggestOkDrop: 10 },
    50,
  );

  expect(detectableDrop).toBeNull();
});
