import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type GradeRequest, gradeAnswer } from "../../src/core/grader.ts";
import {
  createModelClient,
  ModelCallError,
  UnusableReplyError,
} from "../../src/core/model-client.ts";
import { runAll } from "../../src/core/run-all.ts";
import { NEURONS_HEADER, neurons } from "../note-parts.ts";
import { inFixedOrder } from "../study-data/fixed-order.ts";
import type { LabelledSet } from "../study-data/label.ts";
import type { Use } from "../study-data/planted.ts";
import type { Outside } from "../study-data/prepare.ts";
import { goodQuestions, writeNote } from "./note.ts";
import {
  costPerGrading,
  type FailedTry,
  fileName,
  isFinished,
  messagesLeft,
  readResults,
  type StudyMessage,
  saveResults,
  type TestedRound,
  TRIES,
  triesUsed,
} from "./results.ts";
import {
  askedIn,
  QUESTION_ORDER,
  type Question,
  type Questions,
  type Round,
} from "./rounds.ts";
import { readStudyGraders, type StudyGrader } from "./study-graders.ts";

/** Room for one reply, thinking included. */
const DEFAULT_MAX_TOKENS = 1500;
/** Refusals of one request, such as one that is too long. Others affect them all. */
const REFUSED = [400, 413, 422];
/** With this many refusals in a row, the requests themselves aren't the problem. */
const TOO_MANY_REFUSED = 8;

export interface GraderTestOptions {
  /** Which commits to grade. Without it, only the note is rebuilt. */
  use: Use | undefined;
  /** Every round so far. The last one is run. */
  rounds: Round[];
  baseUrl: string;
  /** May be empty when there is nothing left to grade. */
  apiKey: string;
  /** The folder that `npm run study-data` filled. */
  studyData: string;
  outDir: string;
  /** The most to use in one start. Calls already under way can pass it. */
  maxNeurons: number;
  /** 4 by default. More is faster, if the provider allows it. */
  callsAtOnce?: number | undefined;
  fetch: Outside["fetch"];
  log: (line: string) => void;
}

/**
 * Grades the study's messages, saving each grading as it arrives, so that the
 * next start continues where this one stopped. Then rebuilds the note from
 * everything saved. Returns whether what was asked for is finished.
 */
export async function runGraderTest(
  options: GraderTestOptions,
): Promise<boolean> {
  const { use, rounds, outDir, log } = options;
  const messages = readMessages(options.studyData);
  const tested = readTested(rounds, messages, outDir);

  let finished = true;
  const current = rounds.at(-1);
  if (use && current) {
    const round = await currentRound(
      use,
      current,
      rounds.length,
      tested,
      messages,
    );
    if (!tested.includes(round)) tested.push(round);
    await collectGradings(round, costOfEach(tested, current), options);
    finished = isFinished(round);
  }

  const note = join(outDir, "note.md");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    note,
    writeNote(tested, await studyGradersFor(tested, options)),
  );
  log(
    finished
      ? `Finished. See ${note}`
      : "Not finished. Run the same command again to continue.",
  );
  return finished;
}

export interface SettledGrader {
  grader: string;
  /** Sent with every request, such as to turn off its thinking. */
  extraBody?: Record<string, unknown> | undefined;
  /** 1,500 when missing. */
  maxTokens?: number | undefined;
  /** The name it returned, which a later run has to match. */
  model: string | null;
  /**
   * All that were asked. Ask them together again: its accuracy was only
   * measured that way.
   */
  questions: Questions;
  /** Those that passed, or all of them if the owner accepted the round as it is. */
  usable: Question[];
  accepted?: string | undefined;
}

/** The grader and wording that the last round's final test found good enough. */
export async function readSettledGrader({
  rounds,
  studyData,
  outDir,
}: Pick<
  GraderTestOptions,
  "rounds" | "studyData" | "outDir"
>): Promise<SettledGrader> {
  const final = readTested(rounds, readMessages(studyData), outDir).find(
    ({ number, results }) =>
      number === rounds.length && results.use === "final",
  );
  if (!final || !isFinished(final)) {
    throw new Error(
      "The grader isn't settled yet. Finish `npm run grader-test -- final` first.",
    );
  }
  const { grader, extraBody, maxTokens, questions, gradings, requests, use } =
    final.results;
  // The grader's own instructions may have changed since then.
  if (
    requests !==
    (await fingerprintRequests(final.messages, questions, maxTokens))
  ) {
    throw otherSettings(use, final.number);
  }
  const models = new Set(gradings.map(({ model }) => model));
  const [model = null] = models;
  if (models.size > 1) {
    throw new Error("More than one model answered in the grader's final test.");
  }
  const accepted = rounds.at(-1)?.accepted;
  return {
    grader,
    ...(accepted && { accepted }),
    ...(extraBody && { extraBody }),
    ...(maxTokens && { maxTokens }),
    model,
    questions,
    usable: accepted ? askedIn(questions) : goodQuestions(final),
  };
}

/** Everything saved so far. A finished round only needs its right answers to match. */
function readTested(
  rounds: Round[],
  messages: Record<Use, StudyMessage[]>,
  outDir: string,
): TestedRound[] {
  return rounds.flatMap(
    ({ grader, questions, extraBody, maxTokens, change }, n) =>
      (["wording", "final"] as const).flatMap((use) => {
        const number = n + 1;
        const results = readResults(outDir, use, number);
        if (!results) return [];
        const own = withAnswersTo(questions, messages[use]);
        const isSame =
          results.grader === grader &&
          isDeepStrictEqual(results.questions, questions) &&
          isDeepStrictEqual(results.extraBody, extraBody) &&
          results.maxTokens === maxTokens &&
          results.labels === fingerprintLabels(own);
        if (!isSame) throw otherSettings(use, number);
        return [{ number, change, results, messages: own }];
      }),
  );
}

/** Finds the round to continue, or starts it. */
async function currentRound(
  use: Use,
  { grader, questions, extraBody, maxTokens, change }: Round,
  number: number,
  tested: TestedRound[],
  byUse: Record<Use, StudyMessage[]>,
): Promise<TestedRound> {
  const messages = withAnswersTo(questions, byUse[use]);
  const saved = (wanted: Use) =>
    tested.find(
      (round) => round.number === number && round.results.use === wanted,
    );
  const earlier = saved(use);
  if (earlier && isFinished(earlier)) return earlier;
  if (use === "final") {
    const tried = saved("wording");
    if (!tried || !isFinished(tried)) {
      throw new Error(
        `Finish round ${number} on the wording commits first, so that the final test runs once its wording is fixed.`,
      );
    }
    // The grader's own instructions may have changed since then.
    const now = await fingerprintRequests(tried.messages, questions, maxTokens);
    if (tried.results.requests !== now) throw otherSettings("wording", number);
  }
  const requests = await fingerprintRequests(messages, questions, maxTokens);
  if (earlier) {
    if (earlier.results.requests !== requests) throw otherSettings(use, number);
    return earlier;
  }
  checkExamples(questions, byUse.final);
  return {
    number,
    change,
    messages,
    results: {
      use,
      grader,
      questions,
      ...(extraBody && { extraBody }),
      ...(maxTokens && { maxTokens }),
      labels: fingerprintLabels(messages),
      requests,
      startedAt: new Date().toISOString(),
      gradings: [],
      failed: [],
    },
  };
}

/** Grading the others would cost money and count for nothing. */
function withAnswersTo(
  questions: Questions,
  messages: StudyMessage[],
): StudyMessage[] {
  const asked = askedIn(questions);
  return messages.filter(({ answers }) =>
    asked.some((question) => answers[question] !== undefined),
  );
}

/** An example taken from a final-test message would give its answer away. */
function checkExamples(questions: Questions, final: StudyMessage[]): void {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  for (const [, example = ""] of Object.values(questions)
    .join("\n")
    .matchAll(/"([^"]+)"/g)) {
    if (final.some(({ message }) => plain(message).includes(plain(example)))) {
      throw new Error(
        `The example "${example}" is also in a final-test message. Use another one.`,
      );
    }
  }
}

function otherSettings(use: Use, number: number): Error {
  return new Error(
    `${fileName(use, number)} was made with other settings or other study data. Add a new round instead of changing one that has run.`,
  );
}

/** Grades what is missing, and stops when the provider can't go on. */
async function collectGradings(
  round: TestedRound,
  cost: { each: number; source: string },
  { baseUrl, apiKey, outDir, maxNeurons, callsAtOnce, log }: GraderTestOptions,
): Promise<void> {
  const { results, number } = round;
  const left = messagesLeft(round);
  if (left.length === 0) return;
  if (!apiKey) {
    throw new Error("Set CLOUDFLARE_API_KEY and CLOUDFLARE_ACCOUNT_ID first.");
  }
  log(
    `${left.length} gradings to make, about ${Math.round(left.length * cost.each).toLocaleString("en")} Neurons at ${cost.each.toFixed(1)} each (${cost.source})`,
  );

  const grader = createModelClient({
    baseUrl,
    apiKey,
    model: results.grader,
    extraBody: results.extraBody,
  });
  let used = 0;
  let stopped = false;
  const stop = (reason: string) => {
    if (!stopped) log(`Stopped: ${reason}`);
    stopped = true;
  };
  /** Without the cost of each call, the limit on Neurons can't work. */
  const spend = (call: { limits: Record<string, string> }): number | null => {
    if (!call.limits[NEURONS_HEADER]) {
      stop("the provider didn't report the Neurons it used");
      return null;
    }
    const spent = neurons([call]);
    used += spent;
    return spent;
  };
  // Refusals only count against a message once another one gets through. Until
  // then, the provider may be refusing everything.
  let refused: FailedTry[] = [];
  const keepRefused = () => {
    results.failed.push(...refused);
    refused = [];
  };

  const grade = async (message: StudyMessage) => {
    const { id } = message;
    while (!stopped && triesUsed([...results.failed, ...refused], id) < TRIES) {
      if (used >= maxNeurons) {
        stop(`reached the limit of ${maxNeurons} Neurons for one start`);
        return;
      }
      try {
        const { answers, reply } = await gradeAnswer(
          grader,
          requestFor(message, results.questions),
          // One try, so that the cost of every reply is saved.
          { maxTokens: results.maxTokens ?? DEFAULT_MAX_TOKENS, tries: 1 },
        );
        const spent = spend(reply);
        keepRefused();
        results.gradings.push({
          message: id,
          answers,
          model: reply.model,
          tokens: reply.tokens,
          neurons: spent,
        });
        saveResults(outDir, number, results);
        return;
      } catch (error) {
        if (!(error instanceof ModelCallError)) throw error;
        if (error instanceof UnusableReplyError) {
          const spent = spend(error);
          results.failed.push({
            message: id,
            reason: "unreadable",
            neurons: spent,
          });
          saveResults(outDir, number, results);
          continue;
        }
        if (!REFUSED.includes(error.status ?? 0)) {
          stop(error.message);
          return;
        }
        refused.push({ message: id, reason: "refused", neurons: 0 });
        if (refused.length >= TOO_MANY_REFUSED) stop(error.message);
      }
    }
  };
  await runAll(
    left.map((message) => () => grade(message)),
    callsAtOnce,
  );
  if (!stopped && refused.length > 0) {
    keepRefused();
    saveResults(outDir, number, results);
  }
}

function requestFor(
  { diff, message }: StudyMessage,
  questions: Questions,
): GradeRequest {
  return {
    input: diff,
    answer: message,
    questions: askedIn(questions).flatMap((key) => questions[key] ?? []),
  };
}

/**
 * The mean cost so far of this grader's gradings, or a guess before the first.
 * Only rounds with the same settings count, since thinking costs far more.
 */
function costOfEach(
  tested: TestedRound[],
  { grader, extraBody, guessedNeurons }: Round,
) {
  const own = tested
    .map(({ results }) => results)
    .filter(
      (results) =>
        results.grader === grader &&
        isDeepStrictEqual(results.extraBody, extraBody),
    );
  const each = costPerGrading(
    own.flatMap(({ gradings }) => gradings),
    own.flatMap(({ failed }) => failed),
  );
  return each === undefined
    ? { each: guessedNeurons, source: "a guess from a few test calls" }
    : { each, source: "measured" };
}

/** Without them, the rest of the note is still worth having. */
async function studyGradersFor(
  tested: TestedRound[],
  options: GraderTestOptions,
): Promise<StudyGrader[]> {
  const isNeeded = tested.some(
    (round) => round.results.use === "final" && isFinished(round),
  );
  if (!isNeeded) return [];
  try {
    return await readStudyGraders(options.studyData, options);
  } catch (error) {
    options.log(
      `The note leaves out the study's own graders. ${error instanceof Error ? error.message : error}`,
    );
    return [];
  }
}

function fingerprintLabels(messages: StudyMessage[]): string {
  return sha256(
    messages.map(({ id, answers }) => [
      id,
      QUESTION_ORDER.map((question) => answers[question] ?? null),
    ]),
  );
}

/** Uses the real prompts, so that a change to the grader's instructions shows too. */
async function fingerprintRequests(
  messages: StudyMessage[],
  questions: Questions,
  maxTokens = DEFAULT_MAX_TOKENS,
): Promise<string> {
  const prompts: unknown[] = [maxTokens];
  const recorder = {
    ask: async (prompt: string) => {
      prompts.push(prompt);
      throw new ModelCallError("Not sent", { attempts: 0, limits: {} });
    },
  };
  for (const message of messages) {
    await gradeAnswer(recorder, requestFor(message, questions)).catch(() => {});
  }
  return sha256(prompts);
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/**
 * The messages for each use, in a fixed order that looks random. An unfinished
 * run is then a fair sample, so its cost predicts the rest.
 */
function readMessages(folder: string): Record<Use, StudyMessage[]> {
  const file = join(folder, "labelled.json");
  if (!existsSync(file)) {
    throw new Error(`Can't find ${file}. Run \`npm run study-data\` first.`);
  }
  const set: LabelledSet = JSON.parse(readFileSync(file, "utf8"));
  const commits = new Map(set.commits.map((commit) => [commit.hash, commit]));
  const byUse: Record<Use, StudyMessage[]> = { wording: [], final: [] };
  for (const message of inFixedOrder(
    set.messages,
    ({ id }) => `grader-test:${id}`,
  )) {
    const commit = commits.get(message.commit);
    if (!commit) throw new Error(`${file} has no commit for ${message.id}.`);
    byUse[commit.use].push({ ...message, diff: commit.diff });
  }
  return byUse;
}
