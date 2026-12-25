/**
 * Whether a run passed. A number from 0 to 1 is an estimate, for a run that
 * could not be judged.
 */
export type RunResult = boolean | number;

/**
 * One test case: whether each run passed under the old and the new prompt.
 * Both sides need about the same number of runs. A few missing calls do little
 * harm, but very uneven sides raise false alarms.
 */
export interface CaseResults {
  old: RunResult[];
  new: RunResult[];
}

export interface VerdictSettings {
  /** The biggest acceptable drop, in points from 0 to 100. */
  biggestOkDrop: number;
  /** Too many answers are missing or ungraded to trust the results. */
  incomplete?: boolean;
  /**
   * How often the results may be looked at in all, when a check can stop
   * early. Every look needs stronger evidence, so that together they raise no
   * more false alarms than one look does.
   */
  looks?: Looks;
}

export type Looks = 1 | 2 | 3;

/** All in points, except `cases` and `pValue`. Drops are negative changes. */
export interface VerdictNumbers {
  /** Cases compared. A case with no results on one side can't be. */
  cases: number;
  oldPassRate: number;
  newPassRate: number;
  change: number;
  /** 95% interval for the change. With several looks, 95% sure for all of them together. */
  interval: Interval;
  /** The chance of a change at least this large if the prompts were equal. */
  pValue: number;
  /** A positive size, or null if even the largest possible drop is likely to be missed. */
  smallestDetectableDrop: number | null;
}

export interface Interval {
  low: number;
  high: number;
}

export interface Judgement {
  verdict:
    | "Worse"
    | "Better"
    | "No meaningful drop"
    | "Not enough tests"
    | "Incomplete";
  /** "No meaningful drop" warns when the drop is real but within the limit. */
  check: "pass" | "warn" | "fail";
}

export interface Verdict extends Judgement {
  /** Null when there was no case to compare. */
  numbers: VerdictNumbers | null;
}

/** What one look at the results takes, given how many there are in all. */
interface Bar {
  /** A change is real if chance explains it at most this often. */
  threshold: number;
  /** Fewer can never be called real. With one look, 2 in 2^5 is over 5%. */
  minChangedCases: number;
  /** The standard errors a drop needs to be called real 80% of the time. */
  detectableErrors: number;
}

function barFor(looks: Looks): Bar {
  const threshold = 0.05 / looks;
  return {
    threshold,
    minChangedCases: Math.ceil(Math.log2(2 / threshold)),
    // 0.84 for the 80%, plus what it takes to reach the threshold.
    detectableErrors: 0.84 + { 1: 1.96, 2: 2.24, 3: 2.39 }[looks],
  };
}

const MAX_SUBSETS = 10_000;

/** Decides whether a new prompt got worse. docs/statistics.md explains how. */
export function decideVerdict(
  cases: CaseResults[],
  settings: VerdictSettings,
): Verdict {
  const bar = barFor(settings.looks ?? 1);
  const numbers = compare(
    cases.filter((c) => c.old.length > 0 && c.new.length > 0),
    bar,
  );
  return { ...judge(numbers, settings, bar), numbers };
}

function judge(
  numbers: VerdictNumbers | null,
  { biggestOkDrop, incomplete }: VerdictSettings,
  bar: Bar,
): Judgement {
  if (incomplete) return { verdict: "Incomplete", check: "warn" };
  if (!numbers) return { verdict: "Not enough tests", check: "warn" };

  const { change, interval, pValue } = numbers;
  if (isReal(pValue, bar)) {
    if (change > 0) return { verdict: "Better", check: "pass" };
    if (-change >= biggestOkDrop) return { verdict: "Worse", check: "fail" };
    return { verdict: "No meaningful drop", check: "warn" };
  }
  if (interval.low > -biggestOkDrop) {
    return { verdict: "No meaningful drop", check: "pass" };
  }
  return { verdict: "Not enough tests", check: "warn" };
}

function isReal(pValue: number, { threshold }: Bar): boolean {
  return pValue <= threshold;
}

function compare(cases: CaseResults[], bar: Bar): VerdictNumbers | null {
  if (cases.length === 0) return null;

  // Sorted so that the order of the cases can't affect the random subsets.
  const changes = cases
    .map((c) => round(passRate(c.new) - passRate(c.old)))
    .sort((a, b) => a - b);
  const oldPassRate = round(mean(cases.map((c) => passRate(c.old))));
  const change = round(mean(changes));
  const pValue = chanceIfEqual(changes);
  const interval = likelyRange(changes, bar);
  if (isReal(pValue, bar)) {
    if (change < 0) interval.high = Math.min(interval.high, 0);
    else interval.low = Math.max(interval.low, 0);
  }
  return {
    cases: cases.length,
    oldPassRate,
    newPassRate: round(mean(cases.map((c) => passRate(c.new)))),
    change,
    interval,
    pValue,
    smallestDetectableDrop: detectableDrop(cases, bar),
  };
}

/**
 * The paired permutation test. If the prompts were equal, each case's change
 * could as easily have gone the other way. This is the share of all such flips
 * that give a change at least as large as the real one, in either direction.
 * Flipping a subset of cases makes a drop as large or larger exactly when that
 * subset's average change is zero or above.
 */
function chanceIfEqual(changes: number[]): number {
  const means = subsetMeans(changes);
  const down = means.filter((m) => m >= 0).length;
  const up = means.filter((m) => m <= 0).length;
  // The 1 is the empty subset: the result as it was seen.
  return Math.min(1, (2 * (1 + Math.min(down, up))) / (1 + means.length));
}

/**
 * The 95% interval. Each side includes one imaginary case that swung all the
 * way, because a small set can easily miss the kind of case that breaks.
 */
function likelyRange(changes: number[], { threshold }: Bar): Interval {
  const lows = subsetMeans([...changes, -100]);
  const highs = subsetMeans([...changes, 100]);
  // Leave out 2.5% of the subsets on each side, or less with several looks. The
  // empty one is always out.
  const leftOut = Math.floor((threshold / 2) * (lows.length + 1)) - 1;
  return {
    low: lows[leftOut] ?? -100,
    high: highs[highs.length - 1 - leftOut] ?? 100,
  };
}

/**
 * The smallest true drop that would be called real about 80% of the time, or
 * null if there is none. It assumes the hardest kind to see, where a share of
 * the cases break completely and the rest don't move; a drop spread over every
 * case is caught sooner.
 */
function detectableDrop(
  cases: CaseResults[],
  { minChangedCases, detectableErrors }: Bar,
): number | null {
  const oldRates = cases.map((c) => passRate(c.old) / 100);
  const changes = cases.map((c) => (passRate(c.new) - passRate(c.old)) / 100);
  const oldRate = mean(oldRates);
  if (cases.length < minChangedCases || oldRate === 0) return null;

  const change = mean(changes);
  const noise = mean(changes.map((c) => (c - change) ** 2));
  const oldRateSquared = mean(oldRates.map((rate) => rate ** 2));

  // Find the share that makes the drop `detectableErrors` standard errors. If a
  // share s breaks, the drop is s * oldRate and it adds
  // s * oldRateSquared - drop^2 to the noise, which makes this a quadratic in s.
  // Small sets need a little more; taking 3 off the number of cases corrects
  // for that in simulations.
  const perCase = detectableErrors ** 2 / (cases.length - 3);
  const a = oldRate ** 2 * (1 + perCase);
  const b = perCase * oldRateSquared;
  const aboveNoise = (b + Math.sqrt(b * b + 4 * a * perCase * noise)) / (2 * a);

  // A case that never passed can't be seen to break.
  const canBreak = mean(oldRates.map((rate) => (rate > 0 ? 1 : 0)));
  const enoughCases =
    shareThatBreaksEnough(cases.length, minChangedCases) / canBreak;

  const share = Math.max(aboveNoise, enoughCases);
  return share <= 1 ? round(100 * share * oldRate) : null;
}

/** The share of cases that must break for `enough` of them to do so 80% of the time. */
function shareThatBreaksEnough(cases: number, enough: number): number {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 40; step++) {
    const share = (low + high) / 2;
    let chance = (1 - share) ** cases;
    let tooFew = chance;
    for (let broken = 1; broken < enough; broken++) {
      chance *= (((cases - broken + 1) / broken) * share) / (1 - share);
      tooFew += chance;
    }
    if (tooFew > 0.2) low = share;
    else high = share;
  }
  return high;
}

/**
 * The average change of every subset of the cases, sorted. Sets too large to
 * list every subset use a fixed random sample of them.
 */
function subsetMeans(values: number[]): Float64Array {
  const listAll = 2 ** values.length <= MAX_SUBSETS;
  const means = new Float64Array(
    (listAll ? 2 ** values.length : MAX_SUBSETS) - 1,
  );
  const randomBits = seededRandomBits();
  for (let filled = 0; filled < means.length; ) {
    let bits = filled + 1;
    let sum = 0;
    let size = 0;
    for (let i = 0; i < values.length; i++) {
      if (!listAll && i % 32 === 0) bits = randomBits();
      // No branch on the bit: it is random, so a branch would be slow.
      const included = (bits >>> (i % 32)) & 1;
      sum += included * (values[i] ?? 0);
      size += included;
    }
    if (size > 0) means[filled++] = round(sum / size);
  }
  return means.sort();
}

/** Random 32-bit numbers (mulberry32). The fixed seed makes verdicts repeatable. */
function seededRandomBits(): () => number {
  let state = 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), 1 | state);
    bits = (bits + Math.imul(bits ^ (bits >>> 7), 61 | bits)) ^ bits;
    return bits ^ (bits >>> 14);
  };
}

function passRate(results: RunResult[]): number {
  return 100 * mean(results.map(Number));
}

export function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Removes floating-point dust, so that three changes of a third add up to one. */
function round(points: number): number {
  return Math.round(points * 1e6) / 1e6;
}
