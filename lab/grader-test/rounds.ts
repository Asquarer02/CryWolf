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
  /** Room for one reply, thinking included. 1,500 by default. */
  maxTokens?: number;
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
 * The last one is current: the final test uses it.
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
  {
    grader: "@cf/qwen/qwen3.8-27b",
    extraBody: { chat_template_kwargs: { enable_thinking: false } },
    guessedNeurons: 42,
    questions: {
      saysWhat:
        'Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "fix some stuff", "update tests", "initial version" or "finish work on a file", are a no.',
      explainsWhy:
        'Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("for clarity", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no.',
      avoidsInventing:
        "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no.",
    },
    change:
      "Tries Qwen 3.8 27B with round 4's questions, because Gemma missed the bar. Its thinking is off too: with it on, a grading cost about 150 Neurons in three test calls.",
  },
  {
    grader: "@cf/google/gemma-4-26b-a4b-it",
    maxTokens: 2500,
    accepted:
      "Gemma 4 let 6 of 27 vague developer messages through, but it caught 37 of 41 vague AI messages and accepted all 200 clear ones, and the main experiment only grades AI messages. The owner chose to use it alone.",
    guessedNeurons: 45,
    questions: {
      saysWhat:
        'Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no.',
      explainsWhy:
        'Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no.',
      avoidsInventing:
        "Is every claim in the message supported by the change? Loose or incomplete wording is fine, but a claim about something the change doesn't do is a no.",
    },
    change:
      "Tries Gemma 4 with its thinking on, with more room to answer than in round 1. The questions are round 4's, except for three examples whose words also appear in final-test messages.",
  },
  {
    grader: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    guessedNeurons: 25,
    questions: {
      saysWhat:
        'Does the message say specifically what changed? A short message is fine if it names the behaviour or the part that changed. Vague ones, such as "make some changes", "change some tests", "initial version" or "finish work on a file", are a no.',
    },
    change:
      "Asks another grader the question that Gemma 4 missed by the most. Llama 3.3 70B did well on it in the study. Gemma keeps the question it passed in round 6.",
  },
  {
    grader: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    guessedNeurons: 21,
    questions: {
      saysWhat:
        'Does the message tell a reader what was changed? Naming the thing that was fixed, added, removed or updated is enough for a yes, even if details or other parts of the change are missing. It is a no only if the message would fit almost any change, such as "make some changes" or "change some tests".',
    },
    change:
      "Asks for less detail. In round 7, Llama rejected many short but clear messages.",
  },
  {
    grader: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    guessedNeurons: 21,
    questions: {
      saysWhat:
        'Does the message tell a reader what was changed? Naming what was fixed, added, removed or updated is enough for a yes, even if details or other parts of the change are missing. It is a no if the message only names a file, such as "change main.py", or would fit almost any change, such as "make some changes".',
      explainsWhy:
        'Does the message give a reason or purpose for the change, beyond saying what was changed or fixed? A problem it solves or something it improves ("to make it easier to read", "so that empty input works") is a yes. "Fix the list" or "add a null check" alone is a no.',
    },
    change:
      "Asks two questions in one call, as the study did, because Llama often answered a second question that wasn't there. Also says that only naming a file is a no.",
  },
];
