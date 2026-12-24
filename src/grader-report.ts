import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
  type Agreement,
  ENOUGH_LABELS,
  type Judgement,
  measureAgreement,
} from "./core/agreement.ts";
import {
  ConfigError,
  type Environment,
  type LabelledAnswer,
  modelAddress,
  parseConfig,
  parseLabels,
} from "./core/config.ts";
import { gradeAnswer } from "./core/grader.ts";
import { createModelClient, ModelCallError } from "./core/model-client.ts";
import { runAll } from "./core/run-all.ts";
import { oneLine, shorten, withoutControls } from "./untrusted-text.ts";

export const USAGE =
  "crywolf grader-report <labels file> [--config crywolf.yml]";

/** Asks the grader about answers a person has labelled, and reports how often they agree. */
export async function reportOnGrader(
  args: string[],
  env: Environment,
  log: Log,
): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    options: { config: { type: "string", default: "crywolf.yml" } },
    allowPositionals: true,
  });
  const [labelsFile, ...others] = positionals;
  if (!labelsFile || others.length > 0) {
    throw new ConfigError(`Name one labels file: ${USAGE}`);
  }
  const { grader: settings } = parseConfig(
    await readText(values.config),
    values.config,
  );
  const labelled = parseLabels(await readText(labelsFile), labelsFile);
  if (!settings) throw new ConfigError(`${values.config}: grader is missing`);
  const apiKey = env.GRADER_API_KEY;
  if (!apiKey) {
    throw new ConfigError(
      "GRADER_API_KEY is not set. Set it to the key for your grader's provider.",
    );
  }
  const grader = createModelClient({
    baseUrl: modelAddress(settings, "grader", values.config, env),
    apiKey,
    model: settings.name,
  });
  log(`Asking ${settings.name} about ${labelled.length} answers`);
  const maxTokens = settings.max_tokens;

  const graded = labelled.map((): Judgement[] => []);
  const failures: string[] = [];
  await runAll(
    labelled.map(({ labels, ...request }, n) => async () => {
      const questions = Object.keys(labels);
      try {
        const { answers } = await gradeAnswer(
          grader,
          { ...request, questions },
          { maxTokens },
        );
        graded[n] = Object.entries(labels).map(([question, label], q) => ({
          question,
          label,
          graderSaid: answers[q] === true,
        }));
      } catch (error) {
        if (!(error instanceof ModelCallError)) throw error;
        failures[n] = oneLine(error.message);
      }
    }),
  );
  const judgements = graded.flat();
  if (judgements.length === 0) {
    const reasons = [...new Set(failures)].join("; ");
    throw new Error(`The grader could not grade any answer: ${reasons}`);
  }

  describeAgreement(judgements, log);
  describeDisagreements(labelled, graded, log);
  describeFailures(failures, labelled.length, log);
}

type Log = (line: string) => void;

function describeAgreement(judgements: Judgement[], log: Log): void {
  for (const { question, yes, no } of measureAgreement(judgements)) {
    log(`
${question}
  You said yes: ${describeOne(yes)}
  You said no: ${describeOne(no)}`);
  }
}

/** `graded` has the judgements on each labelled answer, in the same order. */
function describeDisagreements(
  labelled: LabelledAnswer[],
  graded: Judgement[][],
  log: Log,
): void {
  const disagreements = graded.flatMap((given, n) =>
    given
      .filter(({ label, graderSaid }) => label !== graderSaid)
      .map(
        ({ question, label, graderSaid }) => `
Answer ${n + 1}: ${question}
  You said ${word(label)}, the grader said ${word(graderSaid)}.
${quote(labelled[n]?.answer ?? "")}`,
      ),
  );
  const { length } = disagreements;
  const answers = graded.filter((given) => given.length > 0).length;
  log(
    length === 0
      ? `\nThe grader agreed with you on every answer it graded (${answers}).`
      : `\nThe grader disagreed with you ${length === 1 ? "once" : `${length} times`}:`,
  );
  for (const disagreement of disagreements) log(disagreement);
}

function describeFailures(failures: string[], total: number, log: Log): void {
  const failed = failures.flatMap(
    (reason, n) => `  Answer ${n + 1}: ${reason}`,
  );
  if (failed.length > 0) {
    log(
      `
WARNING: ${failed.length} of ${total} answers could not be graded and ${failed.length === 1 ? "is" : "are"} left out:
${failed.join("\n")}`,
    );
  }
}

async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new ConfigError(`${file}: can't be read (${code})`);
  }
}

function describeOne({ agreed, labels, accuracy }: Agreement): string {
  const missing = ENOUGH_LABELS - labels;
  if (labels === 0) return `NO LABELS. Label at least ${missing}.`;
  if (!accuracy) {
    return `TOO FEW LABELS. The grader agreed on ${agreed} of ${labels}, but that says little. Label at least ${missing} more.`;
  }
  const { share, low, high } = accuracy;
  return `the grader agreed on ${agreed} of ${labels}, which is ${percentAgreed(share)} (95% interval: ${percent(low)} to ${percent(high)})`;
}

/** Only says 100% if there was no disagreement, and 0% if nothing else. */
function percentAgreed(share: number): string {
  if (share === 0 || share === 1) return percent(share);
  return percent(Math.min(0.99, Math.max(0.01, share)));
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function word(answer: boolean): string {
  return answer ? "yes" : "no";
}

const LONGEST_QUOTE = 300;

/** A model wrote this, so it must not control the terminal or flood it. */
function quote(answer: string): string {
  const start = shorten(withoutControls(answer.trim()), LONGEST_QUOTE);
  return start.replaceAll(/^/gm, "  | ");
}
