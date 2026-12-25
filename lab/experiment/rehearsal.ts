import { MOST_MISSING_SHARE } from "../../src/core/comparison.ts";
import { passRate } from "./analysis.ts";
import type { SavedRun } from "./saved.ts";
import type { Kind } from "./versions.ts";

/** The original must pass at least this often. Unsteady prompts hide small breaks. */
const STEADY_PERCENT = 60;

/**
 * How far below the original each kind should score, in points. The rehearsal
 * is small, so these are wide: a small break can score above the original by luck.
 */
const EXPECTED_DROP: Partial<Record<Kind, { min: number; max: number }>> = {
  reworded: { min: -100, max: 20 },
  small: { min: -5, max: 35 },
  obvious: { min: 30, max: 100 },
};

/** Says why the prompts aren't ready for the main run. Fixed before the first real call. */
export function findProblems(rehearsal: SavedRun): string[] {
  const [original, ...others] = rehearsal.settings.versions;
  const baseline = original && passRate(rehearsal, original);
  if (baseline === undefined) return ["The original has no graded answers."];
  const problems: string[] = [];
  const places = rehearsal.places();
  for (const { id, name } of rehearsal.settings.versions) {
    const own = places.filter(({ version }) => version === id);
    const missing = own.filter((place) => !rehearsal.answer(place).graded);
    if (missing.length / own.length > MOST_MISSING_SHARE) {
      problems.push(
        `${name} is missing ${missing.length} of ${own.length} answers.`,
      );
    }
  }
  if (baseline < STEADY_PERCENT) {
    problems.push(
      `The original passed ${baseline.toFixed(0)}% of the time, under ${STEADY_PERCENT}%.`,
    );
  }
  for (const version of others) {
    const expected = EXPECTED_DROP[version.kind];
    if (!expected) continue;
    const rate = passRate(rehearsal, version);
    if (rate === undefined) continue;
    const drop = baseline - rate;
    if (drop < expected.min) {
      problems.push(
        `${version.name} dropped ${drop.toFixed(0)} points, under ${expected.min}.`,
      );
    } else if (drop > expected.max) {
      problems.push(
        `${version.name} dropped ${drop.toFixed(0)} points, over ${expected.max}.`,
      );
    }
  }
  return problems;
}
