import type { Config } from "./config.ts";
import type { Looks, Verdict } from "./verdict.ts";

/** After how many runs of each case a check looks at its results. */
type LookPlan = [number, ...number[]] & { length: Looks };

type RunSettings = Pick<Config, "runs" | "stop_early">;

/**
 * One look at the end, and up to two before it when the check can stop early.
 * With three runs, that is after 1, 2 and 3 of them.
 */
export function planLooks({ runs, stop_early }: RunSettings): LookPlan {
  if (!stop_early || runs === 1) return [runs];
  if (runs === 2) return [1, 2];
  return [Math.ceil(runs / 3), Math.ceil((2 * runs) / 3), runs];
}

/**
 * Whether the check can stop here. A warning is never clear: more runs could
 * still settle it, or take a small real drop over the limit.
 */
function isClear({ check }: Verdict): boolean {
  return check !== "warn";
}

/**
 * Looks at the results as planned until they are clear. `lookAfter` gives the
 * verdict once every case has had that many runs.
 */
export async function runUntilClear(
  settings: RunSettings,
  lookAfter: (runs: number, looks: Looks) => Verdict | Promise<Verdict>,
): Promise<{ verdict: Verdict; runs: number }> {
  const plan = planLooks(settings);
  const [first, ...later] = plan;
  let runs = first;
  let verdict = await lookAfter(runs, plan.length);
  for (const next of later) {
    if (isClear(verdict)) break;
    runs = next;
    verdict = await lookAfter(runs, plan.length);
  }
  return { verdict, runs };
}
