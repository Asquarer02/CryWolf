import { expect, test } from "vitest";
import {
  casesNeeded,
  checkSetup,
  detectableDrops,
  withPoint,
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

  expect(casesNeeded(steady, 10)).toBeGreaterThanOrEqual(90);
  expect(casesNeeded(steady, 10)).toBeLessThanOrEqual(110);
  expect(casesNeeded(unsteady, 10)).toBeGreaterThanOrEqual(130);
  expect(casesNeeded(unsteady, 10)).toBeLessThanOrEqual(160);
  // Between two sizes on the curve. A separate search found about 220.
  expect(casesNeeded(steady, 5)).toBeGreaterThanOrEqual(200);
  expect(casesNeeded(steady, 5)).toBeLessThanOrEqual(240);
  expect(casesNeeded(unsteady, 1)).toBeNull();
}, 30_000);

test("says when no drop can be noticed", () => {
  const { detectableDrop } = checkSetup(
    { prompt: "unsteady", cases: 10, runs: 1, biggestOkDrop: 10 },
    50,
  );

  expect(detectableDrop).toBeNull();
});

test("never asks for more cases than a setup it says is enough", () => {
  const curve = [
    { cases: 6, detectableDrop: 93 },
    { cases: 200, detectableDrop: 5.4 },
    { cases: 300, detectableDrop: 4.2 },
  ];

  // The page shows 5.4 as "about 5 points".
  expect(casesNeeded(curve, 5)).toBeLessThanOrEqual(200);
  // Fewer than six cases can never show a real change.
  expect(casesNeeded(curve, 92)).toBe(6);
});

test("puts the visitor's own setup on the curve", () => {
  const curve = [
    { cases: 20, detectableDrop: null },
    { cases: 30, detectableDrop: null },
    { cases: 40, detectableDrop: 38 },
  ];

  const same = withPoint(curve, { cases: 30, detectableDrop: 46 });
  const between = withPoint(curve, { cases: 35, detectableDrop: 41 });

  expect(same.map(({ cases }) => cases)).toEqual([20, 30, 40]);
  expect(same[1]?.detectableDrop).toBe(46);
  expect(between.map(({ cases }) => cases)).toEqual([20, 30, 35, 40]);
});
