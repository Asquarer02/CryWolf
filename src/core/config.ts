import { parse } from "yaml";
import * as z from "zod";

/** A mistake in the user's own setup. The message says where to fix it. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

export type Environment = Record<string, string | undefined>;

const text = z.string().min(1);
const oneOrMore = z
  .union([text, z.array(text).min(1)], {
    error: (issue) =>
      issue.input === undefined
        ? undefined
        : "must be text or a list of texts. Put numbers in quotes",
  })
  .transform((value) => [value].flat());

const NOT_AN_ADDRESS =
  "must be a web address, such as https://api.example.com/v1";
const isAddress = (value: string) =>
  z.url({ protocol: /^https?$/ }).safeParse(value).success;

/** CryWolf sets these itself, or could not read the reply if they changed. */
const RESERVED = ["model", "messages", "max_tokens", "stream"];

const modelSchema = z.strictObject({
  base_url: text.refine(
    // One with a variable can only be judged once that is filled in.
    (value) => value.includes("${") || isAddress(value),
    { error: NOT_AN_ADDRESS },
  ),
  name: text,
  max_tokens: z.int().min(1).optional(),
  /** Added to every request as it is, for settings that only some models have. */
  extra_body: z
    .record(text, z.json())
    .superRefine((body, context) => {
      for (const key of RESERVED.filter((name) => name in body)) {
        context.addIssue(`can't set ${key}`);
      }
    })
    .optional(),
});

const yesOrNo = z
  .union([z.boolean(), z.enum(["yes", "Yes", "YES", "no", "No", "NO"])], {
    error: "must be yes or no",
  })
  // YAML 1.2 reads a bare `yes` as text, not as true.
  .transform((value) => value === true || /^yes$/i.test(String(value)));

const configSchema = z.strictObject({
  prompt: text,
  cases: text,
  /** Writes the answers. */
  model: modelSchema,
  /** Answers the questions about them. */
  grader: modelSchema.optional(),
  runs: z.int().min(1).default(3),
  /** Skips the runs that are left once the result is clear. */
  stop_early: z.boolean().default(false),
  /** In points, from 0 to 100. */
  biggest_ok_drop: z.number().min(0).max(100).default(10),
  /** A check that could need more calls than this makes none. */
  max_calls: z.int().min(1).optional(),
  /** Whether the old prompt's answers can come from an earlier run. */
  reuse_answers: z.boolean().default(true),
});

const checksSchema = z
  .strictObject({
    contains: oneOrMore.optional(),
    matches: oneOrMore
      .superRefine((patterns, context) => {
        for (const pattern of patterns) {
          try {
            new RegExp(pattern);
          } catch (error) {
            context.addIssue(
              `is not a valid pattern: ${(error as Error).message}`,
            );
          }
        }
      })
      .optional(),
    valid_json: z.literal(true, { error: "can only be true" }).optional(),
    length: z
      .strictObject({
        min: z.int().min(0).optional(),
        max: z.int().min(0).optional(),
      })
      .refine(({ min, max }) => min !== undefined || max !== undefined, {
        error: "needs a min, a max or both",
      })
      .refine(({ min = 0, max = Number.POSITIVE_INFINITY }) => min <= max, {
        error: "has a min above its max",
      })
      .optional(),
  })
  .refine((checks) => Object.keys(checks).length > 0, {
    error: "must have at least one check",
  });

const casesSchema = z
  .array(
    z
      .strictObject({
        name: text.optional(),
        input: text,
        /** What the grader needs to know to judge the answer. */
        facts: text.optional(),
        checks: checksSchema.default({}),
        /** For the grader, worded so that "yes" is always the good answer. */
        questions: oneOrMore.default([]),
      })
      .refine(
        ({ checks, questions }) =>
          Object.keys(checks).length + questions.length > 0,
        { error: "needs at least one check or question" },
      ),
  )
  .min(1);

const labelsSchema = z
  .array(
    z.strictObject({
      input: text,
      facts: text.optional(),
      answer: text,
      /** The person's own yes or no, by question. */
      labels: z
        .record(text, yesOrNo)
        .refine((labels) => Object.keys(labels).length > 0, {
          error: "must answer at least one question",
        }),
    }),
  )
  .min(1);

export type Config = z.infer<typeof configSchema>;
export type Checks = z.infer<typeof checksSchema>;
export type ModelConfig = z.infer<typeof modelSchema>;
export type TestCase = z.infer<typeof casesSchema>[number];
export type LabelledAnswer = z.infer<typeof labelsSchema>[number];

export function parseConfig(source: string, file: string): Config {
  return validate(configSchema, source, file);
}

/** Undefined when no case has a question, because then it is never asked. */
export function graderInUse(
  { grader }: Config,
  cases: TestCase[],
): ModelConfig | undefined {
  return cases.some((c) => c.questions.length > 0) ? grader : undefined;
}

/**
 * The address of the model or the grader, with each `${NAME}` filled in from
 * `env`, because some providers put an account id there. Only ask for it when
 * the model is needed, because those variables aren't always there.
 */
export function modelAddress(
  { base_url }: ModelConfig,
  field: "model" | "grader",
  file: string,
  env: Environment,
): string {
  const address = base_url.replaceAll(/\$\{(\w+)\}/g, (_, name) => {
    const value = env[name];
    if (value) return value;
    throw new ConfigError(
      `${file}: ${field}.base_url uses \${${name}}, but that variable is not set`,
    );
  });
  if (isAddress(address)) return address;
  throw new ConfigError(`${file}: ${field}.base_url ${NOT_AN_ADDRESS}`);
}

export function parseCases(source: string, file: string): TestCase[] {
  return validate(casesSchema, source, file);
}

/** Answers that a person has judged, to compare the grader with. */
export function parseLabels(source: string, file: string): LabelledAnswer[] {
  return validate(labelsSchema, source, file, "answer");
}

function validate<T extends z.ZodType>(
  schema: T,
  source: string,
  file: string,
  /** What to call one entry, if the file is a list. */
  entry = "case",
): z.infer<T> {
  let value: unknown;
  try {
    value = parse(source);
  } catch (error) {
    throw new ConfigError(`${file}: ${(error as Error).message}`);
  }
  const result = schema.safeParse(value, { error: describe });
  if (result.success) return result.data;
  const problems = result.error.issues.flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map(
          (key) =>
            `${place([...issue.path, key], entry)} is not a field CryWolf knows`,
        )
      : [`${place(issue.path, entry)} ${issue.message}`],
  );
  throw new ConfigError(problems.map((p) => `${file}: ${p}`).join("\n"));
}

/** Finishes a sentence that starts with the field's name. */
function describe(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.input === undefined) return "is missing";
  switch (issue.code) {
    case "invalid_type":
      if (issue.expected === "string") {
        return "must be text. Put numbers in quotes";
      }
      if (issue.expected === "array") return "must be a list";
      if (issue.expected === "object") return "must be a group of fields";
      if (issue.expected === "boolean") return "must be true or false";
      return issue.expected === "int"
        ? "must be a whole number"
        : "must be a number";
    case "too_small":
      return issue.origin === "number" || issue.origin === "int"
        ? `must be at least ${issue.minimum}`
        : "must not be empty";
    case "too_big":
      return `must be at most ${issue.maximum}`;
    default:
      return undefined;
  }
}

/** `model.base_url`, or `case 2: checks.length` inside a list of cases. */
function place(path: PropertyKey[], entry: string): string {
  const [first, ...rest] = path;
  if (first === undefined) return "the file";
  if (typeof first !== "number") return path.map(String).join(".");
  const name = `${entry} ${first + 1}`;
  return rest.length > 0 ? `${name}: ${rest.map(String).join(".")}` : name;
}
