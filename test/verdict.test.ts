import { expect, test } from "vitest";
import { type CaseResults, decideVerdict } from "../src/core/verdict.ts";

const pass = true;
const fail = false;

/** `count` cases that all have the same results. */
function cases(count: number, results: CaseResults): CaseResults[] {
  return Array.from({ length: count }, () => results);
}

const broke: CaseResults = { old: [pass], new: [fail] };

test("six cases that all break are Worse", () => {
  // If the prompts were equal, each case would be as likely to go up as down.
  // All six going the same way has a chance of 2 in 2^6.
  const result = decideVerdict(cases(6, broke), { biggestOkDrop: 10 });

  expect(result.verdict).toBe("Worse");
  expect(result.check).toBe("fail");
  expect(result.numbers).toMatchObject({
    oldPassRate: 100,
    newPassRate: 0,
    change: -100,
    pValue: 2 / 64,
  });
});

test("cases that move in both directions weigh against each other", () => {
  // Seven cases each move by one run in three: six down, one up. Among the
  // 2^7 ways the directions could fall, 8 have at most one up. Doubling that
  // for either direction gives 16 in 128.
  const down: CaseResults = {
    old: [pass, pass, pass],
    new: [pass, pass, fail],
  };
  const up: CaseResults = { old: [pass, pass, fail], new: [pass, pass, pass] };

  const result = decideVerdict([...cases(6, down), up], { biggestOkDrop: 10 });

  expect(result.numbers).toMatchObject({ pValue: 16 / 128 });
  expect(result.verdict).toBe("Not enough tests");
  expect(result.check).toBe("warn");
});

test("repeated runs do not count as extra cases", () => {
  const brokeEveryTime: CaseResults = {
    old: Array(20).fill(pass),
    new: Array(20).fill(fail),
  };

  const result = decideVerdict(cases(3, brokeEveryTime), { biggestOkDrop: 10 });

  expect(result.numbers).toMatchObject({ pValue: 2 / 8 });
  expect(result.verdict).toBe("Not enough tests");
});

test("six cases that all start passing are Better", () => {
  const fixed: CaseResults = { old: [fail], new: [pass] };

  const result = decideVerdict(cases(6, fixed), { biggestOkDrop: 10 });

  expect(result.verdict).toBe("Better");
  expect(result.check).toBe("pass");
});

test("a real drop under the limit passes with a warning, and one at the limit is Worse", () => {
  const fivePoints: CaseResults = {
    old: Array(20).fill(pass),
    new: [fail, ...Array(19).fill(pass)],
  };
  const results = cases(8, fivePoints);

  const under = decideVerdict(results, { biggestOkDrop: 5.1 });
  const at = decideVerdict(results, { biggestOkDrop: 5 });

  expect(under.numbers).toMatchObject({ change: -5, pValue: 2 / 256 });
  expect([under.verdict, under.check]).toEqual(["No meaningful drop", "warn"]);
  expect([at.verdict, at.check]).toEqual(["Worse", "fail"]);
});

test("a larger set gets the same numbers every time, whatever the case order", () => {
  // Nine of thirty cases drop, none rises: 2 in 2^9, or 0.0039.
  const lostOne: CaseResults = {
    old: [pass, pass, pass],
    new: [pass, pass, fail],
  };
  const same: CaseResults = {
    old: [pass, pass, pass],
    new: [pass, pass, pass],
  };
  const results = [...cases(9, lostOne), ...cases(21, same)];

  const result = decideVerdict(results, { biggestOkDrop: 10 });

  expect(result.numbers?.pValue).toBeCloseTo(2 / 512, 2);
  // Nine thirds over thirty cases is a drop of exactly 10, so it is at the limit.
  expect(result.verdict).toBe("Worse");
  expect(decideVerdict(results.toReversed(), { biggestOkDrop: 10 })).toEqual(
    result,
  );
});

const unchanged: CaseResults = { old: [pass], new: [pass] };

test("six unchanged cases still leave room for a large hidden drop", () => {
  // Worked by hand: add one imaginary case that broke, and average every
  // subset of the seven. The lowest averages are -100, then -50 six times.
  // 2.5% of 2^7 subsets is 3, counting the empty one, so the third lowest is
  // the bound. The upper side mirrors it.
  const result = decideVerdict(cases(6, unchanged), { biggestOkDrop: 10 });

  expect(result.numbers).toMatchObject({
    change: 0,
    pValue: 1,
    interval: { low: -50, high: 50 },
  });
  expect(result.verdict).toBe("Not enough tests");
});

test("fewer than six cases rule nothing out", () => {
  const result = decideVerdict(cases(5, unchanged), { biggestOkDrop: 10 });

  expect(result.numbers?.interval).toEqual({ low: -100, high: 100 });
});

test("the interval of a real drop never crosses into a gain", () => {
  const drop = decideVerdict(cases(6, broke), { biggestOkDrop: 10 });
  const gain = decideVerdict(cases(6, { old: [fail], new: [pass] }), {
    biggestOkDrop: 10,
  });

  expect(drop.numbers?.interval).toEqual({ low: -100, high: 0 });
  expect(gain.numbers?.interval).toEqual({ low: 0, high: 100 });
});

test("no meaningful drop needs an interval that stays inside the limit", () => {
  const results = cases(50, unchanged);

  const wide = decideVerdict(results, { biggestOkDrop: 10 });
  const tight = decideVerdict(results, { biggestOkDrop: 2 });

  expect([wide.verdict, wide.check]).toEqual(["No meaningful drop", "pass"]);
  expect([tight.verdict, tight.check]).toEqual(["Not enough tests", "warn"]);
});

test("states the smallest drop it would catch four times in five", () => {
  // It takes six cases moving the same way to call a drop real. With exactly
  // six, all must break: q^6 = 0.8 gives q = 96.35%.
  const six = decideVerdict(cases(6, unchanged), { biggestOkDrop: 10 });

  expect(six.numbers?.smallestDetectableDrop).toBeCloseTo(96.35, 2);
});

test("a case can only lose the points it had", () => {
  // As above, but each case passes half its runs, so breaking costs it 50.
  const half: CaseResults = { old: [pass, fail], new: [pass, fail] };

  const six = decideVerdict(cases(6, half), { biggestOkDrop: 10 });

  expect(six.numbers?.smallestDetectableDrop).toBeCloseTo(96.35 / 2, 2);
});

test("says so when no drop could be detected", () => {
  const tooFew = decideVerdict(cases(5, unchanged), { biggestOkDrop: 10 });
  const nothingToLose = decideVerdict(cases(50, { old: [fail], new: [fail] }), {
    biggestOkDrop: 10,
  });

  expect(tooFew.numbers?.smallestDetectableDrop).toBeNull();
  expect(nothingToLose.numbers?.smallestDetectableDrop).toBeNull();
});

test("the incomplete flag wins over the numbers, which are still reported", () => {
  const result = decideVerdict(cases(6, broke), {
    biggestOkDrop: 10,
    incomplete: true,
  });

  expect([result.verdict, result.check]).toEqual(["Incomplete", "warn"]);
  expect(result.numbers?.change).toBe(-100);
});

test("a case with no results on one side is left out of the comparison", () => {
  const missing: CaseResults = { old: [pass, pass], new: [] };

  const some = decideVerdict([...cases(6, broke), missing], {
    biggestOkDrop: 10,
  });
  const none = decideVerdict([missing], { biggestOkDrop: 10 });

  expect(some.numbers).toMatchObject({
    cases: 6,
    oldPassRate: 100,
    newPassRate: 0,
  });
  expect(none).toEqual({
    verdict: "Not enough tests",
    check: "warn",
    numbers: null,
  });
});

test("with three looks, a change is only real at a third of 5%", () => {
  // Six cases going the same way has a chance of 2 in 2^6, or 3.1%. Seven have
  // 2 in 2^7, or 1.6%, which is just under 1.67%.
  const six = decideVerdict(cases(6, broke), { biggestOkDrop: 10, looks: 3 });
  const seven = decideVerdict(cases(7, broke), { biggestOkDrop: 10, looks: 3 });

  expect(six.verdict).toBe("Not enough tests");
  expect(seven.verdict).toBe("Worse");
});

test("with three looks, the interval is wide enough to hold for all of them", () => {
  // One look puts the ends at -50 and 50, as worked out above. A third of 2.5%
  // of the 2^7 subsets is 1, the empty one, so the lowest average is the bound.
  const result = decideVerdict(cases(6, unchanged), {
    biggestOkDrop: 10,
    looks: 3,
  });

  expect(result.numbers?.interval).toEqual({ low: -100, high: 100 });
});

test("with three looks, a drop takes seven cases to detect", () => {
  // With exactly seven, all must break: q^7 = 0.8 gives q = 96.86%.
  const six = decideVerdict(cases(6, unchanged), {
    biggestOkDrop: 10,
    looks: 3,
  });
  const seven = decideVerdict(cases(7, unchanged), {
    biggestOkDrop: 10,
    looks: 3,
  });

  expect(six.numbers?.smallestDetectableDrop).toBeNull();
  expect(seven.numbers?.smallestDetectableDrop).toBeCloseTo(96.86, 2);
});
