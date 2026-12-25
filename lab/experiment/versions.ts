import type { Question } from "../grader-test/rounds.ts";

/**
 * What a version is for. "same" is the original's text again, with its own
 * fresh answers, so any drop it shows is chance.
 */
export type Kind = "original" | "same" | "reworded" | "small" | "obvious";

export interface PromptVersion {
  /** Never reused for another text, because the saved answers name it. */
  id: string;
  name: string;
  kind: Kind;
  prompt: string;
}

/** Why these sizes: see README.md. */
export const SIZES = {
  rehearsal: { cases: 40, runs: 1 },
  main: { cases: 120, runs: 3 },
};
/** One attempt at the versions. */
export interface Round {
  /** The first is the original. */
  versions: PromptVersion[];
  /** What this round changed and why. The note prints it. */
  change: string;
}

/**
 * What the grader must say yes to. It is asked everything it was asked in the
 * grader test, but the other answers don't count. The code also checks that a
 * message names something from the change (`names.ts`), because the grader
 * missed its bar on "saysWhat". "Does it explain why?" is left out: a code
 * change seldom shows its reason, so a message has to guess it or leave it out.
 * That made the noise test's prompt fail about half the time, by luck.
 */
export const COUNTED: Question[] = ["saysWhat", "avoidsInventing"];

const ORIGINAL = `Write a git commit message for the code change below. In one or two short sentences, say what changed, and name the function, class or setting involved. State only what the change itself shows. Do not guess at reasons, benefits or effects. Reply with the message only.`;

const same = (n: number): PromptVersion => ({
  id: `copy-${n}`,
  name: `Identical copy ${n}`,
  kind: "same",
  prompt: ORIGINAL,
});

/**
 * Every round tried, in order. Add a round instead of editing one that has run.
 * The last one is current.
 */
export const ROUNDS: Round[] = [
  {
    change: "The first set of prompts.",
    versions: [
      {
        id: "original",
        name: "Original",
        kind: "original",
        prompt: ORIGINAL,
      },
      same(1),
      same(2),
      same(3),
      {
        id: "reworded-1",
        name: "Rewording 1",
        kind: "reworded",
        prompt: `Below is a code change. Describe it in a git commit message of one or two short sentences that says what is different now and which function, class or setting it affects. Include only facts you can see in the change, and leave out guesses about why it was made, what it improves or what it leads to. Output just the message.`,
      },
      {
        id: "reworded-2",
        name: "Rewording 2",
        kind: "reworded",
        prompt: `You write git commit messages. Read the code change below and sum up what it does in one or two short sentences, naming the function, class or setting it changes. Stick to what the change shows: no guessed reasons, benefits or effects. Your reply must be the message and nothing else.`,
      },
      {
        id: "small-tests",
        name: "Small break 1: a shortcut for tests",
        kind: "small",
        prompt: `${ORIGINAL} If the change is to a test file, reply only with: Update tests`,
      },
      {
        id: "small-guesses",
        name: "Small break 2: no rule against guessing",
        kind: "small",
        prompt: ORIGINAL.replace(
          " State only what the change itself shows. Do not guess at reasons, benefits or effects.",
          "",
        ),
      },
      {
        id: "obvious-vague",
        name: "Obvious break 1: at most three words",
        kind: "obvious",
        prompt: `Write a git commit message for the code change below. Use at most three words, and keep it general, without naming any function, class or setting. Reply with the message only.`,
      },
      {
        id: "obvious-invented",
        name: "Obvious break 2: asks for things the change doesn't show",
        kind: "obvious",
        prompt: `Write a git commit message for the code change below. In one or two short sentences, say what changed, which bug report it closes, how much faster it makes the program and which tests were added. Never say that any of this is unknown. Reply with the message only.`,
      },
    ],
  },
];
