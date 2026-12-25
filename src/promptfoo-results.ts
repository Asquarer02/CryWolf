import * as z from "zod";
import type { Judged } from "./core/answers.ts";
import { ConfigError } from "./core/config.ts";

/** One assertion's result. An `assert-set` has the results of its parts too. */
interface Part {
  pass: boolean;
  reason?: string | null | undefined;
  assertion?: { type?: string | undefined } | null | undefined;
  metadata?: { graderError?: unknown } | null | undefined;
  componentResults?: (Part | null)[] | null | undefined;
}

const partSchema: z.ZodType<Part> = z.object({
  pass: z.boolean(),
  reason: z.string().nullish(),
  assertion: z.object({ type: z.string().optional() }).nullish(),
  metadata: z.object({ graderError: z.unknown().optional() }).nullish(),
  get componentResults() {
    return z.array(partSchema.nullable()).nullish();
  },
});

/** Promptfoo's `ResultFailureReason`. It is 0 for a pass and 2 for an error. */
const FAILED_AN_ASSERTION = 1;

const testCaseSchema = z.object({
  description: z.string().nullish(),
  vars: z.record(z.string(), z.unknown()).nullish(),
  assert: z.array(z.looseObject({ type: z.string().optional() })).nullish(),
  threshold: z.unknown().optional(),
  assertScoringFunction: z.unknown().optional(),
  options: z.looseObject({ storeOutputAs: z.string().nullish() }).nullish(),
});

type TestCase = z.infer<typeof testCaseSchema>;

const rowSchema = z.object({
  /** Promptfoo gives each combination of prompt and model its own number. */
  promptIdx: z.number(),
  provider: z.object({ id: z.string() }),
  success: z.boolean(),
  failureReason: z.number(),
  error: z.string().nullish(),
  gradingResult: partSchema.nullish(),
  testCase: testCaseSchema,
});

/** Enough to tell which format a file has. */
const fileSchema = z.object({
  results: z.object({ version: z.number() }),
  metadata: z.object({ promptfooVersion: z.string().optional() }).nullish(),
  config: z.object({ providers: z.unknown().optional() }).nullish(),
});

const VERSION = 3;

const rowsSchema = z.object({
  results: z.object({ results: z.array(rowSchema) }),
});

export type Row = z.infer<typeof rowSchema>;

export interface PromptfooTest {
  name: string;
  /** One for each time the test ran. */
  rows: Row[];
}

export interface PromptfooResults {
  /** By what they test, so that the same test can be found in another file. */
  tests: Map<string, PromptfooTest>;
  /** The model that answered. */
  provider: string;
  /** The config's providers with their settings, as text to compare. */
  providerSettings: string;
  /** Older versions of Promptfoo write a judge's error like a no. */
  marksJudgeErrors: boolean;
}

const HOW_TO_SAVE =
  "Save results with: promptfoo eval --repeat 3 --no-cache -o results.json";

/** Reads the file that `promptfoo eval -o results.json` writes. */
export function parsePromptfoo(source: string, file: string): PromptfooResults {
  let content: unknown;
  try {
    content = JSON.parse(source);
  } catch {
    throw new ConfigError(`${file}: is not JSON. ${HOW_TO_SAVE}`);
  }
  const about = fileSchema.safeParse(content).data;
  if (!about) {
    throw new ConfigError(
      `${file}: is not a Promptfoo results file. ${HOW_TO_SAVE}`,
    );
  }
  const { version } = about.results;
  if (version !== VERSION) {
    const advice =
      version < VERSION ? " Run the tests again with a newer Promptfoo." : "";
    throw new ConfigError(
      `${file}: has version ${version} of Promptfoo's results format, and CryWolf reads version ${VERSION}.${advice}`,
    );
  }
  const parsed = rowsSchema.safeParse(content);
  if (!parsed.success) {
    const place = parsed.error.issues[0]?.path.map(String).join(".");
    throw new ConfigError(
      `${file}: ${place} is missing or not what CryWolf expects. Try a Promptfoo version that CryWolf was tested with.`,
    );
  }

  const rows = parsed.data.results.results;
  const [first] = rows;
  if (!first) throw new ConfigError(`${file}: has no results`);
  const combinations = new Set(rows.map((row) => row.promptIdx)).size;
  if (combinations > 1) {
    throw new ConfigError(
      `${file}: has results for ${combinations} combinations of prompt and model, and CryWolf compares one with one. Run Promptfoo for one at a time, using --filter-prompts and --filter-providers.`,
    );
  }
  return {
    tests: groupRepeats(rows),
    provider: first.provider.id,
    providerSettings: sortedJson(about.config?.providers ?? null),
    marksJudgeErrors: marksJudgeErrors(about.metadata?.promptfooVersion),
  };
}

function groupRepeats(rows: Row[]): Map<string, PromptfooTest> {
  // Old versions write what a test remembers from earlier answers into its
  // vars, which would make every repeat look like another test.
  const memory = new Set<string | null | undefined>([
    "_conversation",
    ...rows.map((row) => row.testCase.options?.storeOutputAs),
  ]);
  const tests = new Map<string, PromptfooTest>();
  for (const { testCase, ...row } of rows) {
    const vars = Object.fromEntries(
      Object.entries(testCase.vars ?? {}).filter(([name]) => !memory.has(name)),
    );
    const cleaned = { ...testCase, vars };
    const key = identify(cleaned);
    const test = tests.get(key) ?? { name: nameOf(cleaned), rows: [] };
    test.rows.push({ ...row, testCase: cleaned });
    tests.set(key, test);
  }
  return tests;
}

/**
 * Text that is equal for two tests that ask the same and judge it the same way.
 * Promptfoo's own numbers can't be used: they shift when a test is added.
 */
function identify(testCase: TestCase): string {
  const { vars, assert, threshold, assertScoringFunction, options } = testCase;
  const parts = [vars, assert, threshold, assertScoringFunction, options];
  return sortedJson(parts.map(emptyToNull));
}

/** The same text for the same content, whatever the order of its fields. */
function sortedJson(content: unknown): string {
  return JSON.stringify(content, (_, value) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value,
  );
}

/** Versions differ in whether they write an empty field or leave it out. */
function emptyToNull(value: unknown): unknown {
  const isEmpty =
    typeof value === "object" &&
    value !== null &&
    Object.keys(value).length === 0;
  return isEmpty ? null : value;
}

function nameOf({ description, vars }: TestCase): string {
  const input = JSON.stringify(vars ?? {});
  return description ? `${description} ${input}` : input;
}

/** The first Promptfoo version that marks them, found by running several. */
export const MARKS_JUDGE_ERRORS = "0.121.10";

/** Early versions, such as 0.113, don't write their number. */
function marksJudgeErrors(version: string | undefined): boolean {
  return (
    version !== undefined &&
    version.localeCompare(MARKS_JUDGE_ERRORS, "en", { numeric: true }) >= 0
  );
}

/** The types of assertion whose judge, a model, failed at least once. */
export function failedJudges(rows: Row[]): Set<string> {
  return new Set(
    rows.flatMap((row) =>
      assertionsOf(row)
        .filter(hasJudgeError)
        .flatMap((part) => part.assertion?.type ?? []),
    ),
  );
}

/**
 * Sorts an answer the way CryWolf does its own: failed by code, or judged by a
 * model, or without a judgement because that model failed. `judges` has the
 * types of assertion that need a model. Undefined when no answer came.
 */
export function judgeRow(row: Row, judges: Set<string>): Judged | undefined {
  const { success, failureReason } = row;
  if (!success && failureReason !== FAILED_AN_ASSERTION) return undefined;
  const parts = assertionsOf(row);
  const isJudged = (part: Part) =>
    hasJudgeError(part) || judges.has(part.assertion?.type ?? "");
  // Nothing shows this text. It only has to be there.
  const byCode: Judged = { problems: success ? [] : ["failed an assertion"] };

  // A rating that someone gave in Promptfoo's own viewer is final.
  if (parts.some((part) => part.assertion?.type === "human")) return byCode;
  if (!success && failedByCode(row, isJudged)) return byCode;
  // Also when the answer passed a threshold anyway. Keeping only those would
  // raise the pass rate.
  if (parts.some(hasJudgeError)) return { problems: [], grade: "failed" };
  return parts.some(isJudged)
    ? { problems: [], grade: { passed: success } }
    : byCode;
}

/** Whether a failed answer would have failed whatever the judges said. */
function failedByCode(
  { gradingResult, testCase }: Row,
  isJudged: (part: Part) => boolean,
): boolean {
  const { threshold, assertScoringFunction, assert } = testCase;
  // Then an answer can pass even though one of its assertions fails.
  if (isSet(threshold) || isSet(assertScoringFunction)) return false;
  // The results don't say which set they are for, so one threshold covers all.
  const setsHaveThreshold = (assert ?? []).some(
    (a) => a.type === "assert-set" && isSet(a.threshold),
  );
  return topLevel(gradingResult).some((part) => {
    if (part.pass) return false;
    const inside = part.componentResults;
    if (!inside) return !isJudged(part);
    const parts = inside.filter((p) => p !== null);
    return setsHaveThreshold
      ? !parts.some(isJudged)
      : parts.some((p) => !p.pass && !isJudged(p));
  });
}

function isSet(value: unknown): boolean {
  return value !== undefined && value !== null;
}

/** Why there is no answer, or no judgement on it. Leaves out the stack trace. */
export function whyLost(row: Row): string {
  const reason = assertionsOf(row).find(hasJudgeError)?.reason || row.error;
  return reason?.trim().split("\n")[0] || "no reason given";
}

/** An assertion with a weight of 0 always passes, so its errors don't matter. */
function hasJudgeError(part: Part): boolean {
  return (
    !part.pass &&
    (part.metadata?.graderError === true || hasEmbeddingError(part))
  );
}

/** Promptfoo doesn't mark these, up to at least 0.128.0. */
function hasEmbeddingError({ assertion, reason }: Part): boolean {
  return (
    /^(not-)?similar(:|$)/.test(assertion?.type ?? "") &&
    !/^(Similarity|Distance|None of) /.test(reason ?? "")
  );
}

/** Without the sets, because Promptfoo lists what is in them separately too. */
function assertionsOf({ gradingResult }: Row): Part[] {
  return partsOf(gradingResult).filter((part) => !part.componentResults);
}

/** Without the second listing of what is in a set, which follows the set. */
function topLevel(result: Row["gradingResult"]): Part[] {
  const parts = partsOf(result);
  const top: Part[] = [];
  for (let n = 0; n < parts.length; n++) {
    const part = parts[n] as Part;
    top.push(part);
    n += part.componentResults?.length ?? 0;
  }
  return top;
}

function partsOf(result: Row["gradingResult"]): Part[] {
  return (result?.componentResults ?? []).filter((part) => part !== null);
}
