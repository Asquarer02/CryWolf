import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { gradeAnswer } from "../../src/core/grader.ts";
import {
  createModelClient,
  type ModelAnswer,
  ModelCallError,
  UnusableReplyError,
} from "../../src/core/model-client.ts";
import { runAll } from "../../src/core/run-all.ts";
import { neurons } from "../note-parts.ts";
import { inFixedOrder } from "../study-data/fixed-order.ts";
import type { LabelledSet, Message } from "../study-data/label.ts";
import type { Use } from "../study-data/planted.ts";
import type { Outside } from "../study-data/prepare.ts";
import { writeNote } from "./note.ts";
import type { Questions, Round } from "./rounds.ts";
import { readStudyGraders } from "./study-graders.ts";

const MAX_TOKENS = 1500;
/** How often one message is graded, at most, when the reply can't be read. */
export const TRIES = 3;
/** From a few easy test calls. Only used until there are measured gradings. */
const GUESSED_NEURONS = 8;

/** The order of the questions in the prompt, and of the answers saved. */
export const QUESTION_ORDER = [
  "saysWhat",
  "explainsWhy",
  "avoidsInventing",
] as const satisfies (keyof Questions)[];

/** Holds no text by the study or the model, which could quote the study's data. */
export interface Grading {
  /** The message's id in `labelled.json`. */
  message: string;
  /** In the order of `QUESTION_ORDER`. True means yes. */
  answers: boolean[];
  model: string | null;
  tokens: ModelAnswer["tokens"];
  neurons: number;
}

/** What is saved for one round, on the commits of one use. */
export interface RoundResults {
  settings: {
    use: Use;
    grader: string;
    questions: Questions;
    maxTokens: number;
    /** Identifies the exact messages, code changes and right answers used. */
    studyData: string;
  };
  startedAt: string;
  gradings: Grading[];
  /** Replies that couldn't be read, by message. They cost quota too. */
  unreadable: { message: string; neurons: number }[];
}

/** One round's results with the messages they are about. */
export interface TestedRound {
  number: number;
  change: string;
  results: RoundResults;
  messages: StudyMessage[];
}

/** A message with the code change it describes. */
export type StudyMessage = Message & { diff: string };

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
  const tested = rounds.flatMap((round, n) =>
    (["wording", "final"] as const).flatMap((roundUse) => {
      const results = readResults(outDir, roundUse, n + 1);
      if (!results) return [];
      const own = messages[roundUse];
      if (
        !isDeepStrictEqual(results.settings, settingsFor(round, roundUse, own))
      ) {
        throw new Error(
          `${fileName(roundUse, n + 1)} was made with other settings or other study data. Add a new round instead of changing one that has run.`,
        );
      }
      return [
        { number: n + 1, change: round.change, results, messages: own },
      ] satisfies TestedRound[];
    }),
  );

  let finished = true;
  const current = rounds.at(-1);
  if (use && current) {
    const number = rounds.length;
    const saved = (wanted: Use) =>
      tested.find(
        (round) =>
          round.number === number && round.results.settings.use === wanted,
      );
    const tried = saved("wording");
    if (use === "final" && !(tried && isFinished(tried))) {
      throw new Error(
        `Finish round ${number} on the wording commits first, so that the final test runs once its wording is fixed.`,
      );
    }
    let round = saved(use);
    if (!round) {
      round = {
        number,
        change: current.change,
        results: {
          settings: settingsFor(current, use, messages[use]),
          startedAt: new Date().toISOString(),
          gradings: [],
          unreadable: [],
        },
        messages: messages[use],
      };
      tested.push(round);
    }
    await collectGradings(round, guessCost(tested, current.grader), options);
    finished = isFinished(round);
  }

  const needsStudyGraders = tested.some(
    (round) => round.results.settings.use === "final" && isFinished(round),
  );
  const studyGraders = needsStudyGraders
    ? await readStudyGraders(options.studyData, options)
    : [];
  const note = join(outDir, "note.md");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(note, writeNote(tested, studyGraders));
  log(
    finished
      ? `Finished. See ${note}`
      : "Not finished. Run the same command again to continue.",
  );
  return finished;
}

/** Grades what is missing, and stops at the first call that fails for good. */
async function collectGradings(
  round: TestedRound,
  cost: { each: number; source: string },
  { baseUrl, apiKey, outDir, maxNeurons, log }: GraderTestOptions,
): Promise<void> {
  const { results, number } = round;
  const { grader: model, questions } = results.settings;
  const left = messagesLeft(round);
  if (left.length === 0) return;
  if (!apiKey) {
    throw new Error("Set CLOUDFLARE_API_KEY and CLOUDFLARE_ACCOUNT_ID first.");
  }
  log(
    `${left.length} gradings to make, about ${Math.round(left.length * cost.each).toLocaleString("en")} Neurons at ${cost.each.toFixed(1)} each (${cost.source})`,
  );

  const grader = createModelClient({ baseUrl, apiKey, model });
  let used = 0;
  let stopped = false;
  const stop = (reason: string) => {
    if (!stopped) log(`Stopped: ${reason}`);
    stopped = true;
  };

  const grade = async ({ id, diff, message }: StudyMessage) => {
    while (!stopped && triesUsed(results, id) < TRIES) {
      if (used >= maxNeurons) {
        stop(`reached the limit of ${maxNeurons} Neurons for one start`);
        return;
      }
      try {
        const { answers, reply } = await gradeAnswer(
          grader,
          {
            input: diff,
            answer: message,
            questions: QUESTION_ORDER.map((key) => questions[key]),
          },
          // One try, so that the cost of every reply is saved.
          { maxTokens: MAX_TOKENS, tries: 1 },
        );
        const cost = neurons([reply]);
        used += cost;
        results.gradings.push({
          message: id,
          answers,
          model: reply.model,
          tokens: reply.tokens,
          neurons: cost,
        });
        saveResults(outDir, number, results);
        return;
      } catch (error) {
        if (!(error instanceof ModelCallError)) throw error;
        if (!(error instanceof UnusableReplyError)) {
          stop(error.message);
          return;
        }
        const cost = neurons([error]);
        used += cost;
        results.unreadable.push({ message: id, neurons: cost });
        saveResults(outDir, number, results);
      }
    }
  };
  await runAll(left.map((message) => () => grade(message)));
}

function triesUsed({ unreadable }: RoundResults, id: string): number {
  return unreadable.filter(({ message }) => message === id).length;
}

/** What still has to be graded, leaving out what never got a readable reply. */
function messagesLeft({ results, messages }: TestedRound): StudyMessage[] {
  const graded = new Set(results.gradings.map(({ message }) => message));
  return messages.filter(
    ({ id }) => !graded.has(id) && triesUsed(results, id) < TRIES,
  );
}

export function isFinished(round: TestedRound): boolean {
  return messagesLeft(round).length === 0;
}

/** The mean cost so far of this grader's gradings, or a guess before the first. */
function guessCost(tested: TestedRound[], grader: string) {
  const own = tested
    .filter(({ results }) => results.settings.grader === grader)
    .map(({ results }) => results);
  const gradings = own.flatMap((results) => results.gradings);
  if (gradings.length === 0) {
    return { each: GUESSED_NEURONS, source: "a guess from a few test calls" };
  }
  const total = [...gradings, ...own.flatMap((results) => results.unreadable)]
    .map((call) => call.neurons)
    .reduce((sum, cost) => sum + cost, 0);
  return { each: total / gradings.length, source: "measured" };
}

function settingsFor(
  { grader, questions }: Round,
  use: Use,
  messages: StudyMessage[],
): RoundResults["settings"] {
  const studyData = createHash("sha256")
    .update(
      JSON.stringify(
        messages.map(({ id, diff, message, answers }) => [
          id,
          diff,
          message,
          QUESTION_ORDER.map((question) => answers[question] ?? null),
        ]),
      ),
    )
    .digest("hex");
  return { use, grader, questions, maxTokens: MAX_TOKENS, studyData };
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

function fileName(use: Use, round: number): string {
  return `${use}-${round}.json`;
}

function readResults(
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
function saveResults(outDir: string, round: number, results: RoundResults) {
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, fileName(results.settings.use, round));
  // One grading per line keeps the file short and its changes readable.
  const { gradings, unreadable, ...rest } = results;
  const lines = (items: unknown[]) =>
    items.length === 0
      ? "[]"
      : `[\n${items.map((item) => `    ${JSON.stringify(item)}`).join(",\n")}\n  ]`;
  const start = JSON.stringify(rest, null, 2).slice(0, -2);
  writeFileSync(
    `${file}.tmp`,
    `${start},\n  "gradings": ${lines(gradings)},\n  "unreadable": ${lines(unreadable)}\n}\n`,
  );
  renameSync(`${file}.tmp`, file);
}
