import {
  compareUnchanged,
  isClearPass,
  type Setup,
  typicalDetectableDrop,
} from "../../../lab/detectable-drop/unchanged-prompt.ts";
import { seededRandom } from "../../../lab/seeded-random.ts";

export type { Setup };

export interface SetupCheck {
  /** In whole points, or null if even a complete collapse would probably be missed. */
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
    detectableDrop: wholePoints(typicalDetectableDrop(verdicts)),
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

function wholePoints(drop: number | null): number | null {
  return drop === null ? null : Math.round(drop);
}

/** Test sizes on the calculator's curve. */
const CASE_COUNTS = [10, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500];
export const MAX_CASES = 500;

export interface CurvePoint {
  cases: number;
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

/** The smallest size on the curve that notices the drop, or null if none does. */
export function casesNeeded(curve: CurvePoint[], drop: number): number | null {
  const enough = curve.find(
    ({ detectableDrop }) => detectableDrop !== null && detectableDrop <= drop,
  );
  return enough?.cases ?? null;
}
