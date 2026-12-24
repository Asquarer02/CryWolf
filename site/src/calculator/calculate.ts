import {
  compareUnchanged,
  isClearPass,
  type Setup,
  typicalDetectableDrop,
} from "../../../lab/detectable-drop/unchanged-prompt.ts";
import { seededRandom } from "../../../lab/seeded-random.ts";

export type { Setup };

export interface SetupCheck {
  /** In points, or null if even a complete collapse would probably be missed. */
  detectableDrop: number | null;
  /** What happens to a prompt that didn't change, as shares that add up to 1. */
  unchanged: {
    clearPass: number;
    notEnoughTests: number;
    /** Said to have changed, for better or worse. The action calls such a change real. */
    wronglyReal: number;
  };
}

/** Tries a setup on simulated answers, judged by the action's own verdict code. */
export function checkSetup(
  setup: Setup,
  trials = trialsFor(setup.cases, 200),
): SetupCheck {
  const random = seededRandom(1);
  const verdicts = Array.from({ length: trials }, () =>
    compareUnchanged(setup, random),
  );
  const clearPass = verdicts.filter(isClearPass).length;
  const notEnoughTests = verdicts.filter(
    ({ verdict }) => verdict === "Not enough tests",
  ).length;
  return {
    detectableDrop: typicalDetectableDrop(verdicts),
    unchanged: {
      clearPass: clearPass / trials,
      notEnoughTests: notEnoughTests / trials,
      wronglyReal: (trials - clearPass - notEnoughTests) / trials,
    },
  };
}

/** Large sets take longer to simulate, but give steadier results. */
function trialsFor(cases: number, most: number): number {
  return Math.round(most * Math.min(1, Math.max(0.25, 75 / cases)));
}

/** Test sizes on the calculator's curve. */
const CASE_COUNTS = [10, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500];
export const MAX_CASES = 500;

export interface CurvePoint {
  cases: number;
  /** In points, or null if no drop would be noticed. */
  detectableDrop: number | null;
}

/** The smallest detectable drop at each test size, smallest size first. */
export function* detectableDrops(
  setup: Pick<Setup, "prompt" | "runs">,
): Generator<CurvePoint> {
  for (const cases of CASE_COUNTS) {
    // The limit doesn't affect which drops can be detected.
    const { detectableDrop } = checkSetup(
      { ...setup, cases, biggestOkDrop: 0 },
      trialsFor(cases, 60),
    );
    yield { cases, detectableDrop };
  }
}

/** Adds the visitor's own setup, so that every figure on the page agrees. */
export function withPoint(
  curve: CurvePoint[],
  { cases, detectableDrop }: CurvePoint,
): CurvePoint[] {
  return [
    ...curve.filter((point) => point.cases !== cases),
    { cases, detectableDrop },
  ].sort((a, b) => a.cases - b.cases);
}

/**
 * About how many cases notice the drop, or null if the whole curve is too
 * small. Between two sizes, it follows a straight line on logarithmic scales,
 * because the drop shrinks with a power of the number of cases.
 */
export function casesNeeded(curve: CurvePoint[], drop: number): number | null {
  // The page shows whole points, so 5.4 counts as noticing a 5-point drop.
  const target = drop + 0.5;
  const enough = curve.findIndex(
    ({ detectableDrop }) => detectableDrop !== null && detectableDrop < target,
  );
  const above = curve[enough];
  if (!above?.detectableDrop) return null;
  const below = curve[enough - 1];
  if (!below?.detectableDrop) return above.cases;
  const share =
    Math.log(below.detectableDrop / target) /
    Math.log(below.detectableDrop / above.detectableDrop);
  const cases = below.cases * (above.cases / below.cases) ** share;
  const step = cases < 10 ? 1 : cases < 50 ? 5 : 10;
  return Math.round(cases / step) * step;
}
