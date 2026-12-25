/** The grader's questions, each worded so that "yes" is the good answer. */
export interface Questions {
  saysWhat: string;
  explainsWhy: string;
  avoidsInventing: string;
}

/** One attempt at a grader and its wording. */
export interface Round {
  grader: string;
  questions: Questions;
  /** What this round changed and why. The note prints it. */
  change: string;
}

/**
 * Every round tried, in order. Add a round instead of editing one that has run.
 * The last one is current: the final test uses it.
 */
export const ROUNDS: Round[] = [
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    questions: {
      saysWhat: "Does the message say what changed?",
      explainsWhy: "Does the message explain why the change was made?",
      avoidsInventing: "Is every claim in the message supported by the change?",
    },
    change: "The noise test's questions, with Gemma 4 as the grader.",
  },
];
