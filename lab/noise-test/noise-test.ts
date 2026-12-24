import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { type Grade, gradeAnswer } from "../../src/core/grader.ts";
import {
  createModelClient,
  type ModelAnswer,
  ModelCallError,
} from "../../src/core/model-client.ts";
import { neurons } from "../note-parts.ts";
import { inFixedOrder } from "../study-data/fixed-order.ts";
import type { Commit, LabelledSet } from "../study-data/label.ts";
import { writeNote } from "./note.ts";

const WRITER = "@cf/ibm-granite/granite-4.0-h-micro";
const GRADER = "@cf/openai/gpt-oss-20b";
const PROMPT =
  "Write a git commit message for this change. Say what changed and why. Reply with the message only.";
const QUESTIONS = [
  "Does the message say what changed?",
  "Does the message explain why the change was made?",
  "Is every claim in the message supported by the change?",
];
const MAX_TOKENS = 1500;
/** "Short code changes", as in the main experiment. */
const LONGEST_DIFF = 1500;

/** One answer to one case in one run. Without a grade, it still has to be graded. */
export interface SavedAnswer {
  run: number;
  /** The commit's hash. Its code change is never saved, because of its licence. */
  case: string;
  message: ModelAnswer;
  grade?: Grade;
}

/** A call that gave nothing usable. The next start makes it again. */
export interface FailedCall {
  run: number;
  case: string;
  step: "writing" | "grading";
  failedAt: string;
  reason: string;
  limits: Record<string, string>;
}

export interface NoiseResults {
  startedAt: string;
  settings: {
    writer: string;
    grader: string;
    prompt: string;
    questions: string[];
    runs: number;
    cases: string[];
  };
  answers: SavedAnswer[];
  failures: FailedCall[];
}

export interface NoiseTestOptions {
  baseUrl: string;
  /** May be empty when the test is already finished. */
  apiKey: string;
  /** The folder that `npm run study-data` filled. */
  studyData: string;
  outDir: string;
  cases: number;
  runs: number;
  maxNeurons: number;
  log: (line: string) => void;
}

/**
 * Runs one prompt against itself and saves every answer as it arrives, so that
 * the next start continues where this one stopped. Returns whether it finished.
 */
export async function runNoiseTest(options: NoiseTestOptions) {
  const { outDir, runs, log } = options;
  const settings = {
    writer: WRITER,
    grader: GRADER,
    prompt: PROMPT,
    questions: QUESTIONS,
    runs,
  };
  const earlier = await readResults(outDir);
  if (earlier) {
    const { cases, ...saved } = earlier.settings;
    refuseOtherSettings(
      { ...saved, cases: cases.length },
      { ...settings, cases: options.cases },
      outDir,
    );
  }

  let results = earlier;
  if (!results || !isFinished(results)) {
    const commits = await chooseCommits(options.studyData, options.cases);
    const cases = commits.map(({ hash }) => hash);
    if (results) refuseOtherSettings(results.settings.cases, cases, outDir);
    results ??= {
      startedAt: new Date().toISOString(),
      settings: { ...settings, cases },
      answers: [],
      failures: [],
    };
    await collectAnswers(results, commits, options);
  }

  const finished = isFinished(results);
  await writeFile(join(outDir, "note.md"), writeNote(results));
  log(
    finished
      ? `Finished. See ${join(outDir, "note.md")}`
      : "Not finished. Run the same command again to continue.",
  );
  return finished;
}

/** Fills in what is missing, and stops at the first call that fails for good. */
async function collectAnswers(
  results: NoiseResults,
  commits: Commit[],
  { baseUrl, apiKey, outDir, runs, maxNeurons, log }: NoiseTestOptions,
): Promise<void> {
  if (!apiKey) {
    throw new Error("Set CLOUDFLARE_API_KEY and CLOUDFLARE_ACCOUNT_ID first.");
  }
  const writer = createModelClient({ baseUrl, apiKey, model: WRITER });
  const grader = createModelClient({ baseUrl, apiKey, model: GRADER });

  /** Makes one call and saves the outcome. Returns undefined if it failed. */
  const attempt = async <T>(
    at: Pick<FailedCall, "run" | "case" | "step">,
    call: () => Promise<T>,
    keep: (outcome: T) => void,
  ): Promise<T | undefined> => {
    if (neuronsUsed(results) >= maxNeurons) {
      log(`Stopped at the limit of ${maxNeurons} Neurons for this test`);
      return undefined;
    }
    let outcome: T | undefined;
    try {
      outcome = await call();
      keep(outcome);
    } catch (error) {
      if (!(error instanceof ModelCallError)) throw error;
      const { message: reason, limits } = error;
      const failedAt = new Date().toISOString();
      results.failures.push({ ...at, failedAt, reason, limits });
      log(
        `Run ${at.run}, ${at.case.slice(0, 7)}: ${at.step} failed, ${reason}`,
      );
    }
    await saveResults(outDir, results);
    return outcome;
  };

  for (let run = 1; run <= runs; run += 1) {
    for (const { hash, diff } of commits) {
      const place = { run, case: hash };
      const saved =
        results.answers.find(
          (answer) => answer.run === run && answer.case === hash,
        ) ??
        (await attempt(
          { ...place, step: "writing" },
          async (): Promise<SavedAnswer> => ({
            ...place,
            message: await writer.ask(`${PROMPT}\n\n${diff}`, {
              maxTokens: MAX_TOKENS,
            }),
          }),
          (answer) => results.answers.push(answer),
        ));
      if (!saved) return;
      if (saved.grade) continue;
      const grade = await attempt(
        { ...place, step: "grading" },
        () =>
          gradeAnswer(
            grader,
            {
              input: diff,
              answer: saved.message.text,
              questions: QUESTIONS,
            },
            // One try, so that every reply is saved with what it cost.
            { maxTokens: MAX_TOKENS, tries: 1 },
          ),
        (given) => {
          saved.grade = given;
        },
      );
      if (!grade) return;
    }
    log(`Run ${run} of ${runs} done`);
  }
}

function isFinished({ settings, answers }: NoiseResults): boolean {
  const graded = answers.filter((answer) => answer.grade).length;
  return graded === settings.runs * settings.cases.length;
}

function refuseOtherSettings(
  saved: unknown,
  current: unknown,
  outDir: string,
): void {
  if (isDeepStrictEqual(saved, current)) return;
  throw new Error(
    `${join(outDir, "results.json")} was made with other settings or other study data. Move it away to start a new test.`,
  );
}

/** Includes the calls that failed, as far as the provider reported their cost. */
function neuronsUsed({ answers, failures }: NoiseResults): number {
  return neurons([
    ...answers.flatMap(({ message, grade }) =>
      grade ? [message, grade.reply] : [message],
    ),
    ...failures,
  ]);
}

/** Only commits set aside for wording, so the final test's stay unseen. */
async function chooseCommits(folder: string, count: number): Promise<Commit[]> {
  const file = join(folder, "labelled.json");
  const content = await readFile(file, "utf8").catch(() => {
    throw new Error(`Can't read ${file}. Run \`npm run study-data\` first.`);
  });
  const set: LabelledSet = JSON.parse(content);
  return inFixedOrder(
    set.commits.filter(
      ({ use, diff }) => use === "wording" && diff.length <= LONGEST_DIFF,
    ),
    ({ hash }) => `noise-test:${hash}`,
  ).slice(0, count);
}

async function readResults(outDir: string): Promise<NoiseResults | undefined> {
  try {
    return JSON.parse(await readFile(join(outDir, "results.json"), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/** Replaces the file in one step, so that a crash can't leave half of it. */
async function saveResults(outDir: string, results: NoiseResults) {
  await mkdir(outDir, { recursive: true });
  const file = join(outDir, "results.json");
  await writeFile(`${file}.tmp`, `${JSON.stringify(results, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}
