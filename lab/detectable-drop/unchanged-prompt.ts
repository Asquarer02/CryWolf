import {
  type CaseResults,
  decideVerdict,
  type Verdict,
} from "../../src/core/verdict.ts";

/**
 * How many of its 10 runs each case passed in the noise test. A copy, because
 * importing the raw results would send the generated messages to the website's
 * visitors. A test checks that it matches them.
 */
export const NOISE_TEST_PASSES = [4, 4, 2, 8, 8, 6, 4, 0, 4, 5];

export type PromptKind = "steady" | "unsteady";

/** For each kind of prompt, the chance that a randomly drawn case passes. */
export const passChances: Record<PromptKind, (random: () => number) => number> =
  {
    /** Passes about 90% of the time; 70% of its cases always pass. */
    steady: (random) => {
      const kind = random();
      if (kind < 0.7) return 1;
      return kind < 0.95 ? 0.5 + random() / 2 : random() / 2;
    },
    /** Its cases behave like those in the noise test, which passed 45%. */
    unsteady: (random) => {
      const drawn = Math.floor(random() * NOISE_TEST_PASSES.length);
      return (NOISE_TEST_PASSES[drawn] ?? 0) / 10;
    },
  };

export interface Setup {
  prompt: PromptKind;
  cases: number;
  runs: number;
  /** In points. */
  biggestOkDrop: number;
}

/** Compares a prompt with itself on simulated answers. */
export function compareUnchanged(
  { biggestOkDrop, ...setup }: Setup,
  random: () => number,
): Verdict {
  return decideVerdict(simulateAnswers(setup, random), { biggestOkDrop });
}

/** Simulated answers to an old and a new prompt that break `broken` of the cases. */
export function simulateAnswers(
  {
    prompt,
    cases,
    runs,
    broken = 0,
  }: Omit<Setup, "biggestOkDrop"> & { broken?: number },
  random: () => number,
): CaseResults[] {
  return Array.from({ length: cases }, () => {
    const passChance = passChances[prompt](random);
    // Draws nothing for an unchanged prompt, which keeps docs/statistics.md as is.
    const newChance = broken > 0 && random() < broken ? 0 : passChance;
    const answers = (chance: number) =>
      Array.from({ length: runs }, () => random() < chance);
    return { old: answers(passChance), new: answers(newChance) };
  });
}

/** The median smallest detectable drop, or null if it is usually none. */
export function typicalDetectableDrop(verdicts: Verdict[]): number | null {
  const drops = verdicts
    .map((v) => v.numbers?.smallestDetectableDrop ?? Number.POSITIVE_INFINITY)
    .sort((a, b) => a - b);
  const typical = drops[Math.floor(drops.length / 2)];
  return typical !== undefined && Number.isFinite(typical) ? typical : null;
}

export function isClearPass({ verdict, check }: Verdict): boolean {
  return verdict === "No meaningful drop" && check === "pass";
}
