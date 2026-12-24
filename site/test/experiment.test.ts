import { expect, test } from "vitest";
import {
  type Experiment,
  graderAccuracy,
  promptRows,
} from "../src/results/experiment.ts";

/** One string per case, one mark per run: "1" passed, "0" failed. */
function version(name: string, runs: string[]) {
  return {
    name,
    cases: runs.map((marks) => [...marks].map((mark) => mark === "1")),
  };
}

const experiment: Experiment = {
  startedAt: "2026-01-01",
  biggestOkDrop: 10,
  versions: [
    version("Original", Array(10).fill("111")),
    // Six cases lost one run of three: 6 of 30 answers, a real 20-point drop.
    version("Worse copy", [...Array(6).fill("110"), ...Array(4).fill("111")]),
    // One lost run of 30: a 3.3-point drop that means nothing.
    version("Same copy", ["011", ...Array(9).fill("111")]),
  ],
  gradings: [
    { question: "Says what", writer: "AI", people: true, grader: true },
    { question: "Says what", writer: "AI", people: true, grader: false },
    { question: "Says what", writer: "AI", people: false, grader: false },
    { question: "Says what", writer: "Developer", people: true, grader: true },
  ],
};

test("judges each prompt against the original, beside the simple alarms", () => {
  const [worse, same, ...rest] = promptRows(experiment);

  expect(rest).toEqual([]);
  expect(worse).toMatchObject({
    name: "Worse copy",
    result: { verdict: "Worse", check: "fail" },
    anyDropFails: true,
    fivePointDropFails: true,
  });
  expect(worse?.result.numbers?.change).toBeCloseTo(-20);
  expect(same).toMatchObject({
    result: { check: "warn" },
    anyDropFails: true,
    fivePointDropFails: false,
  });
});

test("reports grader accuracy apart for yes and no, and for each writer", () => {
  expect(graderAccuracy(experiment.gradings)).toEqual([
    {
      question: "Says what",
      writer: "AI",
      yes: { right: 1, of: 2 },
      no: { right: 1, of: 1 },
    },
    {
      question: "Says what",
      writer: "Developer",
      yes: { right: 1, of: 1 },
      no: { right: 0, of: 0 },
    },
  ]);
});
