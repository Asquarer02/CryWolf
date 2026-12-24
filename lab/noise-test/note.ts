import type { ModelAnswer } from "../../src/core/model-client.ts";
import { NEURONS_HEADER, quote } from "../note-parts.ts";
import type { NoiseResults, SavedAnswer } from "./noise-test.ts";
import { DROP_LIMIT, type FalseAlarms, falseAlarms } from "./spread.ts";

/**
 * The stop/go rule, fixed before the first real run. CryWolf promises at most
 * 5% false alarms, so it has nothing to add if a simple check already does that.
 */
const BARELY = 0.05;
const CLEARLY = 0.1;

type Graded = SavedAnswer & Required<Pick<SavedAnswer, "grade">>;

/** Builds the note from saved results only. An unfinished test gets no verdict. */
export function writeNote(results: NoiseResults): string {
  const { settings, startedAt } = results;
  const graded = results.answers.filter(
    (answer): answer is Graded => answer.grade !== undefined,
  );
  const planned = settings.runs * settings.cases.length;
  const intro = `# Noise test

Generated from \`results.json\`. One prompt ran against itself ${settings.runs} times on ${settings.cases.length} cases, starting on ${startedAt.slice(0, 10)}.`;
  if (graded.length < planned) {
    return `${intro}\n\nNot finished: ${graded.length} of ${planned} answers graded.\n`;
  }

  const runs = Array.from({ length: settings.runs }, (_, n) =>
    graded.filter((answer) => answer.run === n + 1),
  );
  const passes = runs.map(passed);
  return `${[
    intro,
    ...verdictSection(falseAlarms(passes, settings.cases.length)),
    ...runsSection(passes, graded, settings),
    ...casesSection(graded, settings.cases),
    ...costSection(graded, results),
    ...examplesSection(graded, settings.cases),
  ].join("\n\n")}\n`;
}

function verdictSection(alarms: FalseAlarms[]): string[] {
  const decisive = alarms.at(-1);
  if (!decisive) return [];
  const { limitDrop: rate, runsPerCase } = decisive;
  const verdict =
    rate >= CLEARLY
      ? "Scores vary"
      : rate > BARELY
        ? "Borderline"
        : "Scores barely vary";
  return [
    "## Verdict",
    `**${verdict}: with ${plural(runsPerCase, "run")} per case, "fail on a ${DROP_LIMIT}-point drop" flags ${percent(rate)} of comparisons between the prompt and itself.** The rule, fixed before the first real run: ${CLEARLY * 100}% or more means scores vary, ${BARELY * 100}% or less means they barely vary, and anything between is borderline.`,
    `| Runs per case | Comparisons | Fail on any drop | Fail on a ${DROP_LIMIT}-point drop | Largest drop |
| --- | --- | --- | --- | --- |
${alarms
  .map(
    (row) =>
      `| ${row.runsPerCase} | ${row.comparisons} | ${percent(row.anyDrop)} | ${percent(row.limitDrop)} | ${row.largestDropPoints.toFixed(1)} points |`,
  )
  .join("\n")}`,
    "Every flag is a false alarm, because the prompt never changed. The comparisons reuse the same runs, so they are not independent, and these rates are estimates for these cases only. Drops and gains are equally likely here, so no rate can pass 50%.",
  ];
}

function runsSection(
  passes: number[],
  graded: Graded[],
  { questions, cases }: NoiseResults["settings"],
): string[] {
  const rates = passes.map((count) => (100 * count) / cases.length);
  const average = rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
  return [
    "## Spread between runs",
    [
      `- Pass rate per run: ${rates.map((rate) => `${round(rate)}%`).join(", ")}`,
      `- Lowest ${round(Math.min(...rates))}%, highest ${round(Math.max(...rates))}%, average ${round(average)}%`,
      ...questions.map((question, n) => {
        const yes = graded.filter(({ grade }) => grade.answers[n]).length;
        return `- "${question}" got a yes for ${yes} of ${graded.length} answers`;
      }),
    ].join("\n"),
  ];
}

function casesSection(graded: Graded[], cases: string[]): string[] {
  const rows = cases.map((hash) => {
    const answers = graded.filter((answer) => answer.case === hash);
    const wordings = new Set(answers.map(({ message }) => message.text)).size;
    return { hash, answers, wordings, passes: passed(answers) };
  });
  return [
    "## Cases",
    `${rows.filter(flips).length} of ${cases.length} cases flipped: the same prompt passed in some runs and failed in others.`,
    `| Case | Passed | Flipped | Different messages | Runs in order |
| --- | --- | --- | --- | --- |
${rows
  .map(
    (row) =>
      `| \`${row.hash.slice(0, 7)}\` | ${row.passes} of ${row.answers.length} | ${flips(row) ? "yes" : "no"} | ${row.wordings} | ${row.answers.map(({ grade }) => (grade.passed ? "✓" : "✗")).join(" ")} |`,
  )
  .join("\n")}`,
  ];
}

function flips({ passes, answers }: { passes: number; answers: Graded[] }) {
  return passes > 0 && passes < answers.length;
}

function costSection(graded: Graded[], { failures }: NoiseResults): string[] {
  const messages = graded.map(({ message }) => message);
  const gradings = graded.map(({ grade }) => grade.reply);
  const total = neurons([...messages, ...gradings, ...failures]);
  return [
    "## Cost",
    [
      `- Per message written: ${costOfEach(messages)}`,
      `- Per message graded: ${costOfEach(gradings)}`,
      `- In total: ${total.toFixed(2)} Neurons, including ${plural(failures.length, "failed call")}`,
    ].join("\n"),
  ];
}

function costOfEach(calls: ModelAnswer[]): string {
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const tokens = calls.flatMap((call) => call.tokens ?? []);
  const used = `${(neurons(calls) / calls.length).toFixed(2)} Neurons`;
  if (tokens.length === 0) return used;
  return `${used}, for ${Math.round(mean(tokens.map(({ input }) => input)))} tokens in and ${Math.round(mean(tokens.map(({ output }) => output)))} out on average`;
}

/** One pass and one fail for each case that flipped. */
function examplesSection(graded: Graded[], cases: string[]): string[] {
  const examples = cases.flatMap((hash) => {
    const answers = graded.filter((answer) => answer.case === hash);
    const pass = answers.find(({ grade }) => grade.passed);
    const fail = answers.find(({ grade }) => !grade.passed);
    if (!pass || !fail) return [];
    return [
      `### \`${hash.slice(0, 7)}\``,
      `Passed in run ${pass.run}:\n\n${quote(pass.message.text)}`,
      `Failed in run ${fail.run} (the grader said ${fail.grade.answers.map((yes) => (yes ? "yes" : "no")).join(", ")}):\n\n${quote(fail.message.text)}`,
    ];
  });
  return examples.length > 0
    ? ["## A pass and a fail from each case that flipped", ...examples]
    : [];
}

function passed(answers: Graded[]): number {
  return answers.filter(({ grade }) => grade.passed).length;
}

/** The quota used, as far as the provider reported it. */
export function neurons(calls: { limits: Record<string, string> }[]): number {
  return calls.reduce(
    (sum, { limits }) => sum + Number(limits[NEURONS_HEADER] ?? 0),
    0,
  );
}

function percent(share: number): string {
  return `${(100 * share).toFixed(1)}%`;
}

function round(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
