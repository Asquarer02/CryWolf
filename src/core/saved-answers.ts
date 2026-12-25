import { createHash } from "node:crypto";
import * as z from "zod";
import { passed, type Run } from "./answers.ts";
import type { Config, TestCase } from "./config.ts";

/** One place for the saved answers of one prompt with one set of settings. */
export interface AnswerStore {
  /** The runs of each case, in order. Undefined when none can be used. */
  load(): Promise<Run[][] | undefined>;
  /** Returns whether it worked. Never rejects. */
  save(runs: Run[][]): Promise<boolean>;
  /**
   * Makes every answer that was saved here so far unusable, whoever saved it.
   * Returns whether it worked. Never rejects.
   */
  retire(): Promise<boolean>;
  /**
   * Keeps the fresh answers of a weekly run beside the saved ones, so that
   * scores can be followed over time. `load` never returns them. Returns
   * whether it worked. Never rejects.
   */
  saveWeekly(runs: Run[][]): Promise<boolean>;
}

/**
 * Raise this when a change to CryWolf makes old saved answers wrong to reuse:
 * another way to write to the model or the grader, to judge an answer or to
 * store it.
 */
const FORMAT = 1;

/**
 * Names everything that shaped a prompt's answers. A change to any of it gives
 * another key, so answers are never reused for something else. It is a hash, so
 * it gives nothing away.
 */
export function answersKey(made: {
  prompt: string;
  cases: TestCase[];
  config: Config;
  /** Where the models are, with any variables filled in. */
  writerUrl: string;
  /** Missing when no case has a question. */
  graderUrl?: string | undefined;
}): string {
  const { prompt, cases, config, writerUrl, graderUrl } = made;
  const { model, grader, runs } = config;
  const parts = [
    FORMAT,
    prompt,
    cases,
    runs,
    [writerUrl, model.name, model.max_tokens],
    graderUrl && [graderUrl, grader?.name, grader?.max_tokens],
    // Only when used, so that answers saved before it existed still count.
    ...(model.extra_body || grader?.extra_body
      ? [[model.extra_body, grader?.extra_body]]
      : []),
  ];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

const modelAnswerSchema = z.object({
  text: z.string(),
  model: z.string().nullable(),
  tokens: z.object({ input: z.number(), output: z.number() }).nullable(),
  responseTimeMs: z.number(),
  finishReason: z.string().nullable(),
  attempts: z.number(),
  limits: z.record(z.string(), z.string()),
});
const runsSchema: z.ZodType<Run[][]> = z.array(
  z.array(
    z.object({
      answer: modelAnswerSchema,
      problems: z.array(z.string()),
      grade: z
        .object({
          answers: z.array(z.boolean()),
          passed: z.boolean(),
          reply: modelAnswerSchema,
        })
        .optional(),
    }),
  ),
);

/** Undefined when the text is damaged, so that the answers are made again. */
export function parseSavedAnswers(text: string): Run[][] | undefined {
  try {
    return runsSchema.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

/** The names that came back, each once. A provider may leave the name out. */
export function modelNames(runs: Run[]): {
  writers: (string | null)[];
  graders: (string | null)[];
} {
  const writers = runs.map(({ answer }) => answer.model);
  const graders = runs.flatMap(({ grade }) =>
    grade && grade !== "failed" ? [grade.reply.model] : [],
  );
  return { writers: [...new Set(writers)], graders: [...new Set(graders)] };
}

/** The names of a model that isn't the one it was. */
export interface NewModel {
  before: (string | null)[];
  now: (string | null)[];
}

/** Which models came back with a name that isn't among the saved ones. */
export function newModels(
  saved: Run[],
  now: Run[],
): { writer: NewModel | undefined; grader: NewModel | undefined } {
  const [old, fresh] = [modelNames(saved), modelNames(now)];
  const compare = (before: (string | null)[], now: (string | null)[]) =>
    // Without a saved grade, there is no grader to mix up.
    before.length > 0 && now.some((name) => !before.includes(name))
      ? { before, now }
      : undefined;
  return {
    writer: compare(old.writers, fresh.writers),
    grader: compare(old.graders, fresh.graders),
  };
}

export function hasNewModel(saved: Run[], now: Run[]): boolean {
  const { writer, grader } = newModels(saved, now);
  return writer !== undefined || grader !== undefined;
}

/** An old case that was run once more. */
export interface Rerun {
  saved: Run[];
  now: Run;
}

/** Counted separately for more passes and for fewer. */
const RARE = 0.05;

/**
 * Whether the reruns pass more or less often than chance explains.
 * docs/statistics.md gives the reasons.
 */
export function passesDiffer(reruns: Rerun[]): boolean {
  // chances[n] is the chance that n reruns pass, if within each case it was
  // luck which of the answers came last.
  let chances = [1];
  for (const { saved, now } of reruns) {
    const all = [...saved, now];
    const pass = all.filter(passed).length / all.length;
    chances = [...chances, 0].map(
      (chance, n) => chance * (1 - pass) + (chances[n - 1] ?? 0) * pass,
    );
  }
  const passes = reruns.filter(({ now }) => passed(now)).length;
  const asFew = sum(chances.slice(0, passes + 1));
  const asMany = sum(chances.slice(passes));
  return Math.min(asFew, asMany) <= RARE;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
