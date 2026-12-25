import { passed, type Run, runResults } from "../core/answers.ts";
import {
  type ComparedCase,
  type ComparisonResult,
  MOST_MISSING_SHARE,
  type OldAnswers,
} from "../core/comparison.ts";
import type { TestCase } from "../core/config.ts";
import type { Grade } from "../core/grader.ts";
import { compareUsage, type Usage } from "../core/usage.ts";
import {
  mean,
  type RunResult,
  type Verdict,
  type VerdictNumbers,
} from "../core/verdict.ts";
import { shorten } from "../untrusted-text.ts";
import type { PromptSetup } from "./changed-prompts.ts";

/** GitHub refuses comments over 65,536 characters. */
export const LONGEST_COMMENT = 60_000;
const LONGEST_ANSWER = 1000;
const LONGEST_LABEL = 200;

const ICONS = { pass: "✅", warn: "⚠️", fail: "❌" };

export const NO_CHANGES = `## CryWolf

No prompt changes are left in this pull request, so there is nothing to check.`;

/** Replaces the verdict of an earlier push, which no longer applies. */
export function renderError(message: string, commit: string): string {
  return `## ❌ CryWolf could not check this pull request

<pre>${escapeText(shorten(message, LONGEST_ANSWER))}</pre>

${renderFooter(commit)}`;
}

/** One changed prompt. Without an old version there is no result. */
export interface Outcome {
  setup: PromptSetup;
  result: ComparisonResult | undefined;
}

export function renderComment(outcomes: Outcome[], commit: string): string {
  const footer = renderFooter(commit);
  const space = (LONGEST_COMMENT - footer.length) / outcomes.length;
  const sections = outcomes.map(({ setup, result }) =>
    result ? renderResult(setup, result, space) : renderNoOldPrompt(setup),
  );
  return [...sections, footer].join("\n\n");
}

function renderFooter(commit: string): string {
  return `<p><sub>Checked at ${commit}</sub></p>`;
}

/** The verdict in one line, for the log. */
export function summarise(
  prompt: string,
  { verdict }: ComparisonResult,
): string {
  const numbers = trustedNumbers(verdict);
  const change = numbers
    ? ` (${percent(numbers.oldPassRate)} before, ${percent(numbers.newPassRate)} now)`
    : "";
  return `${prompt}: ${verdict.verdict}${change}`;
}

/** With too many answers missing, what is left could look like a real result. */
function trustedNumbers({ verdict, numbers }: Verdict): VerdictNumbers | null {
  return verdict === "Incomplete" ? null : numbers;
}

function renderNoOldPrompt({ config }: PromptSetup): string {
  return `## CryWolf: nothing to compare

<p>No old version of ${code(config.prompt)} was found, so its answers were not checked. That is normal for a new prompt. If you moved the config file and changed the prompt together, move the config in a pull request of its own first.</p>`;
}

function renderResult(
  { config }: PromptSetup,
  result: ComparisonResult,
  space: number,
): string {
  const { verdict, cases, oldAnswers, calls, failedCalls } = result;
  const limit = config.biggest_ok_drop;
  const parts = [
    `## ${ICONS[verdict.check]} CryWolf: ${verdict.verdict}`,
    `<p>${code(config.prompt)}: ${explain(verdict, limit)}</p>`,
  ];

  const numbers = trustedNumbers(verdict);
  if (numbers) {
    parts.push(
      `| | Old prompt | New prompt |
| --- | --- | --- |
| Pass rate | ${percent(numbers.oldPassRate)} | ${percent(numbers.newPassRate)} |
${renderUsage(cases)}`,
      `${renderDifference(numbers, limit)}
- **Your limit:** ${limit} points`,
    );
  }
  if (failedCalls.length > 0) {
    parts.push(renderFailedCalls(failedCalls.length, calls));
  }
  parts.push(explainOldAnswers(oldAnswers));

  const runs = cases.flatMap((c) => [...c.old, ...c.new]);
  const { models, graders } = modelNames(runs);
  const about = [
    `${cases.length} cases`,
    `${config.runs} runs each`,
    ...credit("answers by", models),
    ...credit("graded by", graders),
  ];
  const end = `<p><sub>${about.join(" · ")}</sub></p>`;

  const used = [...parts, end].join("\n\n").length;
  if (numbers) parts.push(renderChangedCases(cases, space - used));
  return [...parts, end].join("\n\n");
}

/** `limit` only decides how many decimals are shown. */
export function renderDifference(
  { change, interval, smallestDetectableDrop }: VerdictNumbers,
  limit: number,
): string {
  const [difference, low, high] = [change, interval.low, interval.high].map(
    (value) => signed(value, limit),
  );
  return `- **Difference:** ${difference} points (95% interval: ${low} to ${high})
- **Smallest drop this check can detect:** ${
    smallestDetectableDrop === null
      ? "none. Even a complete collapse could be missed, because there are too few cases or the old prompt hardly ever passed"
      : `${rounded(smallestDetectableDrop)} points`
  }`;
}

export function renderFailedCalls(failed: number, calls: number): string {
  return `${failed} of ${calls} model calls failed. None of them counts as a failed answer. The log says why.`;
}

/** Rows for the table under the verdict. */
function renderUsage(cases: ComparedCase[]): string {
  const usage = compareUsage(cases);
  const row = (
    name: string,
    measure: keyof Usage,
    show: (value: number) => string,
  ) => {
    const [old, now] = [usage.old, usage.new].map((side) => {
      const value = side[measure];
      return value === undefined ? "unknown" : show(value);
    });
    return `| ${name} | ${old} | ${now} |`;
  };
  return [
    row("Tokens in, per answer", "tokensIn", (value) => rounded(value)),
    row("Tokens out, per answer", "tokensOut", (value) => rounded(value)),
    row(
      "Typical response time",
      "responseTimeMs",
      (value) => `${rounded(value / 1000, 2)} s`,
    ),
  ].join("\n");
}

/** The model names that came back with the answers and the gradings. */
export function modelNames(runs: Run[]): {
  models: Set<string | null>;
  graders: Set<string | null>;
} {
  return {
    models: new Set(runs.map((run) => run.answer.model)),
    graders: new Set(
      runs.flatMap((run) => {
        const grade = gradeOf(run);
        return grade ? [grade.reply.model] : [];
      }),
    ),
  };
}

/** Names the models as the provider returned them. It may return no name. */
function credit(what: string, models: Set<string | null>): string[] {
  return [...models].flatMap((model) =>
    model === null ? [] : [`${what} ${code(model)}`],
  );
}

function explain({ verdict, check, numbers }: Verdict, limit: number): string {
  const yourLimit = `your limit of ${limit} points`;
  switch (verdict) {
    case "Worse":
      return `the drop is unlikely to be chance, and it is at or over ${yourLimit}.`;
    case "Better":
      return "the gain is unlikely to be chance.";
    case "No meaningful drop": {
      if (check === "pass")
        return `any drop is likely smaller than ${yourLimit}.`;
      const real = `the drop is real, but within ${yourLimit}.`;
      const low = numbers?.interval.low ?? 0;
      return low < -limit
        ? `${real} It could be larger than your limit: the 95% interval reaches ${signed(low, limit)} points.`
        : real;
    }
    case "Not enough tests":
      return `these results can't rule out a drop as big as ${yourLimit}. More cases would help most.`;
    case "Incomplete":
      return `too many of the old or new prompt's answers are missing or could not be graded: more than ${100 * MOST_MISSING_SHARE}%, or every one that needed grading. So CryWolf can't compare them. This says nothing about the new prompt. Run the check again once the provider works.`;
  }
}

function explainOldAnswers(answers: OldAnswers): string {
  const made = "The old prompt's answers were made for this check";
  const reused = "The old prompt's answers were reused from an earlier run.";
  switch (answers.status) {
    case "turned off":
      return `${made}, because reuse is turned off.`;
    case "none saved":
      return `${made}, because none were saved for this prompt with these cases and settings.`;
    case "call limit":
      return `${made}. There were saved ones, but max_calls leaves no room to check whether they still hold.`;
    case "new model":
      return `${made}. There were saved ones, but a model with another name answers now.`;
    case "new pass rate":
      return `${made}. There were saved ones, but CryWolf reran ${counted(answers.rerunCases, "old case")}, and they passed more or less often than chance explains.`;
    case "reused":
      return answers.rerunCases > 0
        ? `${reused} CryWolf reran ${counted(answers.rerunCases, "old case")} and found no clear difference.`
        : `${reused} CryWolf tried to rerun a few old cases to see if they still hold, but those calls failed.`;
  }
}

function counted(count: number, what: string): string {
  return `${count} ${what}${count === 1 ? "" : "s"}`;
}

/** What the two sets of answers are called. */
interface Labels {
  old: string;
  new: string;
}

/** The biggest drops first, then the gains. Leaves out those that don't fit. */
export function renderChangedCases(
  cases: ComparedCase[],
  space: number,
  labels: Labels = { old: "Old prompt", new: "New prompt" },
): string {
  const old = runResults(cases.map((c) => c.old));
  const now = runResults(cases.map((c) => c.new));
  const passShare = (results: RunResult[] | undefined) =>
    mean((results ?? []).map(Number));
  const changed = cases
    .map((compared, index) => ({
      ...compared,
      name: `Case ${index + 1}${compared.testCase.name ? `: ${compared.testCase.name}` : ""}`,
      change: passShare(now?.[index]) - passShare(old?.[index]),
    }))
    // A case with no answers on one side has no change to show.
    .filter(({ change }) => Math.abs(change) > 1e-9)
    .sort((a, b) => a.change - b.change);
  if (changed.length === 0) return "No case changed.";

  const title = `### ${changed.length} of ${cases.length} cases changed`;
  // Leaves room for the line about cases that don't fit.
  let left = space - title.length - 100;
  const shown: string[] = [];
  for (const each of changed) {
    const block = renderCase(each, labels);
    if (block.length > left) continue;
    left -= block.length;
    shown.push(block);
  }
  const hidden = changed.length - shown.length;
  const more = hidden > 0 ? [`${hidden} more changed but don't fit here.`] : [];
  return [title, ...shown, ...more].join("\n\n");
}

/**
 * Untrusted text is only ever put inside HTML blocks, where GitHub doesn't read
 * Markdown. Such a block ends at a blank line, except for `<pre>`, which needs
 * to start its own.
 */
function renderCase(
  compared: ComparedCase & { name: string; change: number },
  labels: Labels,
): string {
  const dropped = compared.change < 0;
  return `<details><summary>${code(compared.name)} passed ${count(compared.old)} before, ${count(compared.new)} now</summary>

${renderFailedQuestions(compared)}

${renderAnswer(labels.old, compared.testCase, compared.old, dropped)}

${renderAnswer(labels.new, compared.testCase, compared.new, !dropped)}

</details>`;
}

/** Counts over all runs, because only one answer from each side is shown. */
function renderFailedQuestions(compared: ComparedCase): string {
  const { questions } = compared.testCase;
  const failed = questions.flatMap((question, n) => {
    const old = countNo(compared.old, n);
    const now = countNo(compared.new, n);
    if (old.no + now.no === 0) return [];
    // The totals keep answers that were never graded from looking good.
    const sides = [
      old.graded > 0
        ? `no for ${old.no} of ${old.graded} old`
        : "none of the old were graded",
      now.graded > 0
        ? `${old.graded > 0 ? "" : "no for "}${now.no} of ${now.graded} new`
        : "none of the new were graded",
    ];
    return [`<li>${code(question)}: ${sides.join(", ")}</li>`];
  });
  return failed.length > 0
    ? `<p>Questions that got a no from the grader:</p><ul>${failed.join("")}</ul>`
    : "";
}

function countNo(runs: Run[], question: number) {
  const grades = runs.flatMap((run) => gradeOf(run) ?? []);
  return {
    graded: grades.length,
    no: grades.filter(({ answers }) => !answers[question]).length,
  };
}

function gradeOf({ grade }: Run): Grade | undefined {
  return grade === "failed" ? undefined : grade;
}

function failedQuestions({ questions }: TestCase, run: Run): string[] {
  const grade = gradeOf(run);
  return grade ? questions.filter((_, n) => !grade.answers[n]) : [];
}

/** Shows one answer that explains the change: a pass from the better side, a failure from the other. */
function renderAnswer(
  side: string,
  testCase: TestCase,
  runs: Run[],
  showPass: boolean,
): string {
  const run = runs.find((r) => passed(r) === showPass);
  if (!run) return "";
  const list = (texts: string[]) => texts.map((t) => code(t)).join(", ");
  // The grader is only asked when the code checks found nothing.
  const why =
    run.problems.length > 0
      ? `It ${list(run.problems)}`
      : `The grader said no to ${list(failedQuestions(testCase, run))}`;
  return `<p>${side}, an answer that ${showPass ? "passed" : `failed. ${why}`}:</p>

<pre>${escapeText(shorten(run.answer.text, LONGEST_ANSWER))}</pre>`;
}

function count(runs: Run[]): string {
  const ungraded = runs.filter((run) => run.grade === "failed").length;
  const note = ungraded > 0 ? ` (${ungraded} could not be graded)` : "";
  return `${runs.filter(passed).length} of ${runs.length}${note}`;
}

/** A short piece of untrusted text on one line. GitHub makes no links inside `<code>`. */
export function code(text: string): string {
  const line = text.replaceAll(/\s+/g, " ");
  return `<code>${escapeText(shorten(line, LONGEST_LABEL))}</code>`;
}

function escapeText(text: string): string {
  return (
    text
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      // An invisible space after the @ keeps it from notifying anyone.
      .replaceAll("@", "@\u200b")
  );
}

export function percent(value: number): string {
  return `${rounded(value)}%`;
}

/** Adds decimals to a change that would otherwise look equal to the limit. */
function signed(value: number, limit: number): string {
  const size = Math.abs(value);
  let digits = 1;
  while (
    digits < 6 &&
    size !== limit &&
    rounded(size, digits) === rounded(limit, digits)
  ) {
    digits += 1;
  }
  const text = rounded(size, digits);
  if (text === "0") return text;
  return `${value < 0 ? "−" : "+"}${text}`;
}

function rounded(value: number, digits = 1): string {
  return String(Number(value.toFixed(digits)));
}
