import { type Judged, passed } from "./core/answers.ts";
import { MOST_MISSING_SHARE } from "./core/comparison.ts";
import type { Verdict, VerdictNumbers } from "./core/verdict.ts";

/** With too many answers missing, what is left could look like a real result. */
export function trustedNumbers({
  verdict,
  numbers,
}: Verdict): VerdictNumbers | null {
  return verdict === "Incomplete" ? null : numbers;
}

export function explain(
  { verdict, check, numbers }: Verdict,
  limit: number,
): string {
  const yourLimit = `your limit of ${limit} points`;
  switch (verdict) {
    case "Worse":
      return `the drop is unlikely to be chance, and it is at or over ${yourLimit}.`;
    case "Better":
      return "the gain is unlikely to be chance.";
    case "No meaningful drop": {
      if (check === "pass")
        return `any drop is likely smaller than ${yourLimit}.`;
      const real = `the drop is real, but within ${yourLimit}.`;
      const low = numbers?.interval.low ?? 0;
      return low < -limit
        ? `${real} It could be larger than your limit: the 95% interval reaches ${signed(low, limit)} points.`
        : real;
    }
    case "Not enough tests":
      return `these results can't rule out a drop as big as ${yourLimit}. More cases would help most.`;
    case "Incomplete":
      return `too many of the old or new prompt's answers are missing or could not be graded: more than ${100 * MOST_MISSING_SHARE}%, or every one that needed grading. So CryWolf can't compare them. This says nothing about the new prompt. Run the check again once the provider works.`;
  }
}

/** The change with its interval. */
export function difference(
  { change, interval }: VerdictNumbers,
  limit: number,
): string {
  const [size, low, high] = [change, interval.low, interval.high].map((value) =>
    signed(value, limit),
  );
  return `${size} points (95% interval: ${low} to ${high})`;
}

export function detectableDrop({
  smallestDetectableDrop,
}: VerdictNumbers): string {
  return smallestDetectableDrop === null
    ? "none. Even a complete collapse could be missed, because there are too few cases or hardly any of the old answers passed"
    : `${rounded(smallestDetectableDrop)} points`;
}

/** How many answers to one case passed. */
export function countPassed(runs: Judged[]): string {
  const ungraded = runs.filter((run) => run.grade === "failed").length;
  const note = ungraded > 0 ? ` (${ungraded} could not be graded)` : "";
  return `${runs.filter(passed).length} of ${runs.length}${note}`;
}

export function percent(value: number): string {
  return `${rounded(value)}%`;
}

/** Adds decimals to a change that would otherwise look equal to the limit. */
function signed(value: number, limit: number): string {
  const size = Math.abs(value);
  let digits = 1;
  while (
    digits < 6 &&
    size !== limit &&
    rounded(size, digits) === rounded(limit, digits)
  ) {
    digits += 1;
  }
  const text = rounded(size, digits);
  if (text === "0") return text;
  return `${value < 0 ? "−" : "+"}${text}`;
}

export function rounded(value: number, digits = 1): string {
  return String(Number(value.toFixed(digits)));
}

export function counted(count: number, what: string): string {
  return `${count} ${what}${count === 1 ? "" : "s"}`;
}
