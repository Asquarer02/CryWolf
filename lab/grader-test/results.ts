import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { ModelAnswer } from "../../src/core/model-client.ts";
import type { Message } from "../study-data/label.ts";
import type { Use } from "../study-data/planted.ts";
import type { Questions } from "./rounds.ts";

/** How often one message is tried, at most, when it gives no usable reply. */
export const TRIES = 3;

/** Holds no text by the study or the model, which could quote the study's data. */
export interface Grading {
  /** The message's id in `labelled.json`. */
  message: string;
  /** One for each question asked, in `QUESTION_ORDER`. True means yes. */
  answers: boolean[];
  model: string | null;
  tokens: ModelAnswer["tokens"];
  /** Null when the provider didn't report it. */
  neurons: number | null;
}

/** A try that gave no grading. It is never counted as a wrong answer. */
export interface FailedTry {
  message: string;
  /** "refused" means the provider rejected this request, as it does if one is too long. */
  reason: "unreadable" | "refused";
  /** An unreadable reply costs quota too. Null when that wasn't reported. */
  neurons: number | null;
}

/** What is saved for one round, on the commits of one use. */
export interface RoundResults {
  use: Use;
  grader: string;
  questions: Questions;
  extraBody?: Record<string, unknown>;
  /** 1,500 when missing. */
  maxTokens?: number;
  /** Identifies the messages and their right answers. */
  labels: string;
  /**
   * Identifies the prompts and `maxTokens`, so that a resumed run can't mix two
   * versions. `extraBody` is compared on its own.
   */
  requests: string;
  startedAt: string;
  gradings: Grading[];
  failed: FailedTry[];
}

/** A message with the code change it describes. */
export type StudyMessage = Message & { diff: string };

/** One round's results with the messages they are about. */
export interface TestedRound {
  number: number;
  change: string;
  results: RoundResults;
  messages: StudyMessage[];
}

/** What still has to be graded, leaving out what ran out of tries. */
export function messagesLeft({
  results,
  messages,
}: TestedRound): StudyMessage[] {
  const graded = new Set(results.gradings.map(({ message }) => message));
  return messages.filter(
    ({ id }) => !graded.has(id) && triesUsed(results.failed, id) < TRIES,
  );
}

export function triesUsed(failed: FailedTry[], id: string): number {
  return failed.filter(({ message }) => message === id).length;
}

export function isFinished(round: TestedRound): boolean {
  return messagesLeft(round).length === 0;
}

/**
 * The mean cost of a grading, with the failed tries, because unreadable replies
 * use quota as well. Undefined until there is a grading with a known cost.
 */
export function costPerGrading(
  gradings: Grading[],
  failed: FailedTry[],
): number | undefined {
  const known = gradings.filter(({ neurons }) => neurons !== null).length;
  if (known === 0) return undefined;
  const total = [...gradings, ...failed].reduce(
    (sum, { neurons }) => sum + (neurons ?? 0),
    0,
  );
  return total / known;
}

export function fileName(use: Use, round: number): string {
  return `${use}-${round}.json`;
}

export function readResults(
  outDir: string,
  use: Use,
  round: number,
): RoundResults | undefined {
  const file = join(outDir, fileName(use, round));
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : undefined;
}

/**
 * Replaces the file in one step, so that a crash can't leave half of it. It is
 * synchronous, so that calls made at the same time can't mix up their writes.
 */
export function saveResults(
  outDir: string,
  round: number,
  results: RoundResults,
): void {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, fileName(results.use, round));
  // One grading per line keeps the file short and its changes readable.
  const { gradings, failed, ...rest } = results;
  const lines = (items: unknown[]) =>
    items.length === 0
      ? "[]"
      : `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`;
  const start = JSON.stringify(rest, null, 2).slice(0, -2);
  writeFileSync(
    `${file}.tmp`,
    `${start},\n  "gradings": ${lines(gradings)},\n  "failed": ${lines(failed)}\n}\n`,
  );
  renameSync(`${file}.tmp`, file);
}
