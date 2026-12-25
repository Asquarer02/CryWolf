/** The order of the questions in the prompt, and of the answers saved. */
export const QUESTION_ORDER = [
  "saysWhat",
  "explainsWhy",
  "avoidsInventing",
] as const;
export type Question = (typeof QUESTION_ORDER)[number];

/** Each is worded so that "yes" is the good answer. A dropped one is left out. */
export type Questions = Partial<Record<Question, string>>;

/** The questions that weren't dropped, in order. */
export function askedIn(questions: Questions): Question[] {
  return QUESTION_ORDER.filter((question) => questions[question] !== undefined);
}

/** One attempt at a grader and its wording. */
export interface Round {
  grader: string;
  /** Neurons per grading, from a few test calls, until there are measured ones. */
  guessedNeurons: number;
  questions: Questions;
  /** What this round changed and why. The note prints it. */
  change: string;
}

/**
 * Every round tried, in order. Add a round instead of editing one that has run.
 * The last one is current: the final test uses it. If Gemma 4 misses the bar, the
 * next grader to try is `@cf/qwen/qwen3.8-27b`, at about 84 Neurons a grading.
 */
export const ROUNDS: Round[] = [
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    guessedNeurons: 8,
    questions: {
      saysWhat: "Does the message say what changed?",
      explainsWhy: "Does the message explain why the change was made?",
      avoidsInventing: "Is every claim in the message supported by the change?",
    },
    change: "The noise test's questions, with Gemma 4 as the grader.",
  },
];
