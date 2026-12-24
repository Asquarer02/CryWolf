import { type CurvePoint, MAX_CASES, type Setup } from "./calculate.ts";

/** The words and positions the calculator shows, on the server and in the browser. */

export const defaultSetup: Setup = {
  prompt: "unsteady",
  cases: 50,
  runs: 3,
  biggestOkDrop: 10,
};

export function noticeText(
  { cases, runs }: Setup,
  detectableDrop: number | null,
): string {
  const size = `With ${plural(cases, "case")} and ${plural(runs, "run")}`;
  return detectableDrop === null
    ? `${size}, CryWolf would probably miss even a complete collapse.`
    : `${size}, CryWolf notices a drop of about ${plural(Math.round(detectableDrop), "point")}.`;
}

export function neededText(
  { runs, biggestOkDrop }: Setup,
  needed: number | null,
): string {
  const drop = `To notice a drop of ${plural(biggestOkDrop, "point")} with ${plural(runs, "run")}`;
  return needed === null
    ? `${drop}, you’d need more than ${MAX_CASES} cases.`
    : `${drop}, use about ${needed} cases.`;
}

export function callsText({ cases, runs }: Setup): string {
  const answers = 2 * cases * runs;
  return `Each check needs up to ${answers.toLocaleString("en-GB")} answers from your model, half from the old prompt and half from the new, and a grading for each answer that a model grades.`;
}

export function percent(share: number): string {
  if (share > 0 && share < 0.01) return "under 1%";
  return `${Math.round(100 * share)}%`;
}

export function dropText({ detectableDrop }: CurvePoint): string {
  return detectableDrop === null
    ? "None"
    : plural(Math.round(detectableDrop), "point");
}

export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** With fewer, no drop can be noticed, so nothing falls off the chart. */
const MIN_CASES = 5;
export const CASE_TICKS = [MIN_CASES, 10, 20, 50, 100, 200, MAX_CASES];
/** The top of the chart, in points. */
export const MAX_DROP = 100;
export const DROP_TICKS = [0, 25, 50, 75, MAX_DROP];

/** Positions on the chart, in percent from its left and top. */
export function chartX(cases: number): number {
  const position =
    Math.log(cases / MIN_CASES) / Math.log(MAX_CASES / MIN_CASES);
  return 100 * Math.min(1, Math.max(0, position));
}

export function chartY(drop: number): number {
  return 100 * (1 - Math.min(MAX_DROP, drop) / MAX_DROP);
}

export function curvePath(curve: CurvePoint[]): string {
  return curve
    .flatMap(({ cases, detectableDrop }) =>
      detectableDrop === null
        ? []
        : `${chartX(cases).toFixed(2)} ${chartY(detectableDrop).toFixed(2)}`,
    )
    .map((point, n) => `${n ? "L" : "M"}${point}`)
    .join(" ");
}
