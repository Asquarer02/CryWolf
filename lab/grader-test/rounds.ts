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
  /** Sent with every request, such as to turn off the grader's thinking. */
  extraBody?: Record<string, unknown>;
  /** Neurons per grading, from a few test calls, until there are measured ones. */
  guessedNeurons: number;
  questions: Questions;
  /** What this round changed and why. The note prints it. */
  change: string;
  /**
   * Only when the project's owner decided to use a round that missed the bar:
   * what they accepted and why. The main experiment's note prints it.
   */
  accepted?: string;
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
    change:
      "The noise test's questions, with Gemma 4 as the grader. Stopped after a few messages: it thinks for hundreds of tokens before each reply, which cost about 40 Neurons a grading instead of 8, and sometimes ran out of room to answer.",
  },
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
    guessedNeurons: 7,
    questions: {
      saysWhat: "Does the message say what changed?",
      explainsWhy: "Does the message explain why the change was made?",
      avoidsInventing: "Is every claim in the message supported by the change?",
    },
    change: "The same questions, with the grader's thinking turned off.",
  },
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
    guessedNeurons: 7,
    questions: {
      saysWhat:
        'Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests" or "finish work on a file", are a no.',
      explainsWhy:
        'Does the message give a reason or purpose for the change, such as the problem it solves or what it is meant to improve ("for clarity", "to handle empty input")? Only describing the change is a no.',
      avoidsInventing:
        "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no.",
    },
    change:
      "Says what counts as vague, as a reason and as unsupported. In round 2, the grader accepted vague messages, missed short reasons, and rejected loosely worded ones.",
  },
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
    guessedNeurons: 7,
    questions: {
      saysWhat:
        'Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests", "initial version" or "finish work on a file", are a no.',
      explainsWhy:
        'Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("for clarity", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no.',
      avoidsInventing:
        "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no.",
    },
    change:
      "Says that naming a fix is not a reason. In round 3, the grader took plain fixes for reasons.",
  },
];
