import { runUntilClear } from "../../src/core/early-stopping.ts";
import {
  type CaseResults,
  decideVerdict,
  type Verdict,
} from "../../src/core/verdict.ts";

/**
 * What a check would have decided if it could stop early, and after how many
 * runs, given the results of all its runs in the order they were made.
 */
export function replayWithEarlyStopping(
  results: CaseResults[],
  { runs, biggestOkDrop }: { runs: number; biggestOkDrop: number },
): Promise<{ verdict: Verdict; runs: number }> {
  return runUntilClear({ runs, stop_early: true }, (used, looks) =>
    decideVerdict(
      results.map((c) => ({
        old: c.old.slice(0, used),
        new: c.new.slice(0, used),
      })),
      { biggestOkDrop, looks },
    ),
  );
}
