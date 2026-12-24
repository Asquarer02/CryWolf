import { expect, test } from "vitest";
import { seededRandom } from "../lab/seeded-random";
import { type Run, runResults } from "../src/core/comparison";
import { type CaseResults, decideVerdict, mean } from "../src/core/verdict";

const RUNS = 3;

/**
 * Half of the 5%, as the rest is gains, plus three standard errors of
 * simulation error for 1,000 trials.
 */
const MOST_FALSE_ALARMS = 0.025 + 3 * 0.005;

function isRealDrop({ numbers }: ReturnType<typeof decideVerdict>): boolean {
  return numbers !== null && numbers.change < 0 && numbers.pValue <= 0.05;
}

/** Cases that pass 80% of the time, of which `broken` never pass any more. */
function simulate(random: () => number, count: number, broken = 0) {
  return Array.from({ length: count }, (): CaseResults => {
    const newRate = random() < broken ? 0 : 0.8;
    const run = (rate: number) => () => random() < rate;
    return {
      old: Array.from({ length: RUNS }, run(0.8)),
      new: Array.from({ length: RUNS }, run(newRate)),
    };
  });
}

/** The share of simulated comparisons for which `matches` is true. */
function share(
  trials: number,
  results: () => CaseResults[],
  matches: (result: ReturnType<typeof decideVerdict>) => boolean,
) {
  let hits = 0;
  for (let i = 0; i < trials; i++) {
    if (matches(decideVerdict(results(), { biggestOkDrop: 10 }))) hits++;
  }
  return hits / trials;
}

test.each([8, 12, 20])(
  "with %i cases and equal prompts, a drop is called real at most 1 time in 40",
  (count) => {
    const random = seededRandom(count);

    const falseAlarms = share(1000, () => simulate(random, count), isRealDrop);

    expect(falseAlarms).toBeLessThanOrEqual(MOST_FALSE_ALARMS);
  },
  20_000,
);

test("a few calls missing on one side do not add false alarms", () => {
  const random = seededRandom(3);

  const falseAlarms = share(
    1000,
    () =>
      simulate(random, 20).map((results) => ({
        ...results,
        old: results.old.filter(() => random() >= 0.2),
      })),
    isRealDrop,
  );

  expect(falseAlarms).toBeLessThanOrEqual(MOST_FALSE_ALARMS);
}, 20_000);

/** Answers that pass their code checks half the time, and then the grader 80% of the time. */
function simulateGraded(
  random: () => number,
  runs: number,
  failing: number,
): Run[] {
  const reply = {
    text: "",
    model: null,
    tokens: null,
    responseTimeMs: 0,
    finishReason: null,
    attempts: 1,
    limits: {},
  };
  return Array.from({ length: runs }, (): Run => {
    if (random() >= 0.5) return { answer: reply, problems: ["is bad"] };
    const yes = random() < 0.8;
    return {
      answer: reply,
      problems: [],
      grade:
        random() < failing ? "failed" : { answers: [yes], passed: yes, reply },
    };
  });
}

test.each([1, 3])(
  "failed gradings on one side do not add false alarms, with %i runs",
  (runs) => {
    const random = seededRandom(4);
    const prompt = (failing: number) =>
      runResults(
        Array.from({ length: 50 }, () => simulateGraded(random, runs, failing)),
      ) ?? [];

    const falseAlarms = share(
      1000,
      () => {
        const [old, now] = [prompt(0), prompt(0.35)];
        return old.map((results, n) => ({ old: results, new: now[n] ?? [] }));
      },
      isRealDrop,
    );

    expect(falseAlarms).toBeLessThanOrEqual(MOST_FALSE_ALARMS);
  },
  20_000,
);

test.each([1, 3])(
  "failed gradings don't move the average pass rate, with %i runs",
  (runs) => {
    const random = seededRandom(5);
    const results = runResults(
      Array.from({ length: 50_000 }, () => simulateGraded(random, runs, 0.35)),
    );

    const average = mean((results ?? []).map((each) => mean(each.map(Number))));

    // Leaving the ungraded answers out would make it 30% to 32%.
    expect(average).toBeGreaterThan(0.39);
    expect(average).toBeLessThan(0.41);
  },
);

test("a drop of the detectable size is caught about 80% of the time", () => {
  const random = seededRandom(1);
  // For 40 cases passing 80% of the time, 3 runs each, before any drop.
  const sizes = Array.from(
    { length: 100 },
    () =>
      decideVerdict(simulate(random, 40), { biggestOkDrop: 10 }).numbers
        ?.smallestDetectableDrop ?? Number.NaN,
  );
  const typical = sizes.reduce((sum, size) => sum + size, 0) / sizes.length;

  const caught = share(
    500,
    () => simulate(random, 40, typical / 80),
    ({ verdict }) => verdict === "Worse",
  );

  expect(caught).toBeGreaterThan(0.75);
  expect(caught).toBeLessThan(0.9);
}, 20_000);

test("a drop at the limit is rarely passed as no meaningful drop", () => {
  const random = seededRandom(2);

  const missed = share(
    500,
    () => simulate(random, 60, 10 / 80),
    ({ verdict, check }) =>
      verdict === "No meaningful drop" && check === "pass",
  );

  expect(missed).toBeLessThanOrEqual(0.05);
}, 20_000);
