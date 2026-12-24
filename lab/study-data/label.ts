import { inFixedOrder } from "./fixed-order.ts";
import { type Planted, plantMistake, type Use } from "./planted.ts";

const commitsInStudy = 400;
const commitsForWording = 100;
const raters = [1, 2, 3, 4, 5, 6];
const questions = ["what", "why"] as const;

/** The columns we read from each of the study's files. */
export const columns = {
  "commits.csv": [
    "hash",
    "git_diff_u3",
    "developer_message",
    "generated_message",
  ],
  "human_ratings.csv": [
    "hash",
    "commit_message",
    ...questions.flatMap((question) =>
      raters.map((rater) => scoreColumn(question, rater)),
    ),
  ],
};

/** A row of one of the study's files, by column name. */
export type Row = Record<string, string>;

/** What the command writes to `labelled.json`. */
export interface LabelledSet {
  commits: Commit[];
  messages: Message[];
}

export interface Commit {
  hash: string;
  diff: string;
  use: Use;
}

export interface Message {
  id: string;
  /** The hash of the commit it describes. */
  commit: string;
  writer: "developer" | "ai";
  message: string;
  answers: Answers;
  /** Set only on copies with a planted mistake. */
  planted?: Planted;
}

/** The right answers to the grader's questions. A missing one is unknown. */
export interface Answers {
  saysWhat?: boolean;
  explainsWhy?: boolean;
  /**
   * False for a planted mistake. True is assumed rather than rated: it is only
   * given where raters agree that the message describes the change.
   */
  avoidsInventing?: boolean;
}

/** Labels the messages that raters agree on, and plants mistakes in copies. */
export function labelMessages(commits: Row[], ratings: Row[]): LabelledSet {
  const hashes = new Set(commits.map((commit) => value(commit, "hash")));
  if (hashes.size !== commitsInStudy || commits.length !== commitsInStudy) {
    throw new Error(
      `commits.csv has ${hashes.size} commits, but the study has ${commitsInStudy}.`,
    );
  }
  const wording = new Set(
    inFixedOrder([...hashes], (hash) => hash).slice(0, commitsForWording),
  );
  const ratingsByMessage = new Map(
    ratings.map((row) => [
      messageKey(value(row, "hash"), value(row, "commit_message")),
      row,
    ]),
  );

  const set: LabelledSet = { commits: [], messages: [] };
  for (const row of commits) {
    const hash = value(row, "hash");
    const diff = value(row, "git_diff_u3");
    const use: Use = wording.has(hash) ? "wording" : "final";
    set.commits.push({ hash, diff, use });

    for (const [writer, column] of [
      ["developer", "developer_message"],
      ["ai", "generated_message"],
    ] as const) {
      const message = value(row, column);
      const rating = ratingsByMessage.get(messageKey(hash, message));
      if (!rating) {
        throw new Error(
          `human_ratings.csv has no ratings for the ${column} of commit ${hash}.`,
        );
      }
      const answers: Answers = {
        saysWhat: agreedAnswer(rating, "what"),
        explainsWhy: agreedAnswer(rating, "why"),
      };
      if (answers.saysWhat === undefined && answers.explainsWhy === undefined) {
        continue;
      }
      const id = `${hash}:${writer}`;
      const original = { id, commit: hash, writer, message, answers };
      set.messages.push(original);

      const copy = answers.saysWhat && plantMistake(id, message, diff, use);
      if (!copy) continue;
      answers.avoidsInventing = true;
      set.messages.push({
        ...original,
        ...copy,
        id: `${id}:planted`,
        answers: { avoidsInventing: false },
      });
    }
  }
  return set;
}

/** At least five of the six raters must clearly say yes (3-4) or no (0-1). */
function agreedAnswer(
  rating: Row,
  question: (typeof questions)[number],
): boolean | undefined {
  const scores = raters.map((rater) => {
    const column = scoreColumn(question, rater);
    const score = value(rating, column);
    if (!/^[0-4]$/.test(score)) {
      throw new Error(
        `human_ratings.csv has "${score}" for ${column} on commit ${rating.hash}. Scores go from 0 to 4.`,
      );
    }
    return Number(score);
  });
  if (scores.filter((score) => score >= 3).length >= 5) return true;
  if (scores.filter((score) => score <= 1).length >= 5) return false;
  return undefined;
}

function scoreColumn(question: string, rater: number): string {
  return `human_${question}@V${rater}`;
}

function messageKey(hash: string, message: string): string {
  return `${hash}\n${message}`;
}

function value(row: Row, column: string): string {
  return row[column] ?? "";
}
