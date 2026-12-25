import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { SettledGrader } from "../grader-test/grader-test.ts";
import { askedIn } from "../grader-test/rounds.ts";
import { inFixedOrder } from "../study-data/fixed-order.ts";
import type { Commit, LabelledSet } from "../study-data/label.ts";
import type { Use } from "../study-data/planted.ts";
import { refuseInsideRepository } from "../study-data/prepare.ts";
import {
  type CollectOptions,
  collectAnswers,
  fingerprintAsking,
} from "./collect.ts";
import { changedSince, currentCommit, refuseOtherCode } from "./fixed-code.ts";
import { NAME_CHECK } from "./names.ts";
import { writeNote } from "./note.ts";
import { writeReading } from "./reading.ts";
import { findProblems } from "./rehearsal.ts";
import {
  fileName,
  SavedMessages,
  SavedRun,
  type Settings,
  type Stage,
  type TestedRound,
} from "./saved.ts";
import { COUNTED, type Round } from "./versions.ts";

const WRITER = "@cf/ibm-granite/granite-4.0-h-micro";
/** "Short code changes", as in the noise test. */
const LONGEST_DIFF = 1500;
/** The rehearsal keeps away from the main run's commits, so the prompts can't be tuned to them. */
const COMMITS_FOR: Record<Stage, Use> = { rehearsal: "wording", main: "final" };
/** From the noise test and the grader test, until there is a measured one. */
const GUESSED_NEURONS = 33.77;

export interface ExperimentOptions extends CollectOptions {
  /** Which stage to run, or "read" to write answers for a person to read. Without it, only the note is rebuilt. */
  command: Stage | "read" | undefined;
  /** Every round so far. The last one is run. */
  rounds: Round[];
  sizes: Record<Stage, { cases: number; runs: number }>;
  /** Only called to start a run. */
  readGrader: () => Promise<SettledGrader>;
  /** The repository that holds this code. */
  repo: string;
  /** The folder that `npm run study-data` filled. */
  studyData: string;
  outDir: string;
  /** How many comparisons to draw for each rate in the note. */
  resamples: number;
}

/**
 * Runs the prompt versions, saving each answer as it arrives, so that the next
 * start continues where this one stopped. Then rebuilds the note from
 * everything saved. Returns whether what was asked for is finished.
 */
export async function runExperiment(
  options: ExperimentOptions,
): Promise<boolean> {
  const { command, rounds, outDir, resamples, log } = options;
  const tested = rounds.map((round, n) => readRound(round, n + 1, outDir));

  if (command === "read") {
    writeReading(tested, readCommits(options.studyData), options);
    return true;
  }

  let finished = true;
  const current = tested.at(-1);
  const round = rounds.at(-1);
  if (command && current && round) {
    const saved =
      current[command] ?? (await startRun(command, round, current, options));
    current[command] = saved;
    if (!saved.isFinished) await continueRun(saved, tested, options);
    finished = saved.isFinished;
  }

  const note = join(outDir, "note.md");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    note,
    await writeNote(tested, {
      resamples,
      changedSince: (commit) => changedSince(options.repo, commit),
    }),
  );
  log(
    finished
      ? `Finished. See ${note}`
      : "Not finished. Run the same command again to continue.",
  );
  return finished;
}

function readRound(round: Round, number: number, outDir: string): TestedRound {
  const read = (stage: Stage) => {
    const saved = SavedRun.read(outDir, stage, number);
    if (
      saved &&
      !isDeepStrictEqual(saved.settings.versions, versionsFor(stage, round))
    ) {
      throw new Error(
        `${fileName(stage, number)} was made with other prompts. Add a new round instead of changing one that has run.`,
      );
    }
    return saved;
  };
  return {
    number,
    change: round.change,
    rehearsal: read("rehearsal"),
    main: read("main"),
  };
}

/** The copies only matter for false alarms, which the rehearsal doesn't measure. */
function versionsFor(stage: Stage, { versions }: Round) {
  return stage === "main"
    ? versions
    : versions.filter(({ kind }) => kind !== "same");
}

async function startRun(
  stage: Stage,
  round: Round,
  { number, rehearsal }: TestedRound,
  { readGrader, repo, studyData, outDir, sizes, apiKey }: ExperimentOptions,
): Promise<SavedRun> {
  requireKey(apiKey);
  const { grader, extraBody, maxTokens, accepted, model, questions, usable } =
    await readGrader();
  for (const key of COUNTED) {
    if (usable.includes(key)) continue;
    throw new Error(
      `The grader test didn't find the question "${key}" good enough, so the experiment can't use it.`,
    );
  }
  const asked = askedIn(questions).map((key) => ({
    text: questions[key] ?? "",
    isCounted: COUNTED.includes(key),
  }));
  const asking = await fingerprintAsking(asked.map(({ text }) => text));
  if (stage === "main") {
    if (!rehearsal?.isFinished) {
      throw new Error(
        `Finish the rehearsal of round ${number} first: npm run experiment -- rehearsal`,
      );
    }
    const isSame = isDeepStrictEqual(
      [
        rehearsal.settings.grader,
        rehearsal.settings.graderExtraBody,
        rehearsal.settings.graderMaxTokens,
        rehearsal.settings.questions,
        rehearsal.settings.nameCheck,
        rehearsal.settings.asking,
      ],
      [grader, extraBody, maxTokens, asked, NAME_CHECK, asking],
    );
    if (!isSame) {
      throw new Error(
        `The rehearsal of round ${number} used another grader, or other settings, questions or instructions. Add a new round.`,
      );
    }
    const problems = findProblems(rehearsal);
    if (problems.length > 0) {
      throw new Error(
        `The prompts aren't ready, so add a round with better ones:\n${problems.join("\n")}`,
      );
    }
  }

  const { cases, runs } = sizes[stage];
  const commits = readCommits(studyData);
  const chosen = inFixedOrder(
    [...commits.values()].filter(
      ({ use, diff }) =>
        use === COMMITS_FOR[stage] && diff.length <= LONGEST_DIFF,
    ),
    ({ hash }) => `experiment:${hash}`,
  )
    .slice(0, cases)
    .map(({ hash }) => hash);
  if (chosen.length < cases) {
    throw new Error(
      `The study data has only ${chosen.length} short code changes for this, not ${cases}.`,
    );
  }
  const settings: Settings = {
    stage,
    commit: currentCommit(repo),
    startedAt: new Date().toISOString(),
    writer: WRITER,
    grader,
    ...(extraBody && { graderExtraBody: extraBody }),
    ...(maxTokens && { graderMaxTokens: maxTokens }),
    ...(accepted && { graderAccepted: accepted }),
    questions: asked,
    nameCheck: NAME_CHECK,
    versions: versionsFor(stage, round),
    runs,
    cases: chosen,
    inputs: fingerprint(chosen, commits),
    asking,
    names: {
      ...(rehearsal && stage === "main" && rehearsal.modelNames),
      grading: model,
    },
  };
  return SavedRun.start(outDir, number, settings);
}

async function continueRun(
  saved: SavedRun,
  tested: TestedRound[],
  options: ExperimentOptions,
): Promise<void> {
  requireKey(options.apiKey);
  const { settings } = saved;
  const current = tested.at(-1);
  refuseInsideRepository(options.studyData);
  refuseOtherCode(options.repo, settings.commit);
  const commits = readCommits(options.studyData);
  if (fingerprint(settings.cases, commits) !== settings.inputs) {
    throw new Error(
      "The study data has changed since this run started. Use the same copy.",
    );
  }
  const left = saved.placesLeft().length;
  const measured =
    saved.neuronsPerAnswer ?? current?.rehearsal?.neuronsPerAnswer;
  const each = measured ?? GUESSED_NEURONS;
  options.log(
    `${left} of ${saved.places().length} answers left, about ${Math.round(left * each).toLocaleString("en")} Neurons at ${each.toFixed(1)} each (${measured === undefined ? "a guess" : "measured"})`,
  );
  const diffs = new Map(
    [...commits.values()].map(({ hash, diff }) => [hash, diff]),
  );
  const messages = new SavedMessages(
    options.studyData,
    settings,
    tested.length,
  );
  const used = tested
    .flatMap(({ rehearsal, main }) => [rehearsal, main])
    .reduce((sum, run) => sum + (run?.neurons ?? 0), 0);
  await collectAnswers(saved, messages, diffs, used, options);
}

function requireKey(apiKey: string): void {
  if (!apiKey) {
    throw new Error("Set CLOUDFLARE_API_KEY and CLOUDFLARE_ACCOUNT_ID first.");
  }
}

function fingerprint(hashes: string[], commits: Map<string, Commit>): string {
  const diffs = hashes.map((hash) => commits.get(hash)?.diff ?? null);
  return createHash("sha256").update(JSON.stringify(diffs)).digest("hex");
}

function readCommits(folder: string): Map<string, Commit> {
  const file = join(folder, "labelled.json");
  if (!existsSync(file)) {
    throw new Error(`Can't find ${file}. Run \`npm run study-data\` first.`);
  }
  const set: LabelledSet = JSON.parse(readFileSync(file, "utf8"));
  return new Map(set.commits.map((commit) => [commit.hash, commit]));
}
