import { changedCases, passed, type Run, runResults } from "../core/answers.ts";
import type {
  ComparedCase,
  ComparisonResult,
  OldAnswers,
} from "../core/comparison.ts";
import type { TestCase } from "../core/config.ts";
import { planLooks } from "../core/early-stopping.ts";
import type { Grade } from "../core/grader.ts";
import { modelNames } from "../core/saved-answers.ts";
import { compareUsage, type Usage } from "../core/usage.ts";
import { shorten } from "../untrusted-text.ts";
import {
  counted,
  countPassed,
  detectableDrop,
  difference,
  explain,
  percent,
  rounded,
  trustedNumbers,
} from "../verdict-text.ts";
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

/** Ends every comment and report. */
export function renderFooter(commit: string): string {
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
      `- **Difference:** ${difference(numbers, limit)}
- **Smallest drop this check can detect:** ${detectableDrop(numbers)}
- **Your limit:** ${limit} points${planLooks(config).length > 1 ? `\n${explainRuns(result, config.runs)}` : ""}`,
    );
  }
  if (failedCalls.length > 0) {
    parts.push(renderFailedCalls(failedCalls.length, calls));
  }
  parts.push(explainOldAnswers(oldAnswers));

  const runs = cases.flatMap((c) => [...c.old, ...c.new]);
  const { writers, graders } = modelNames(runs);
  const about = [
    `${cases.length} cases`,
    `${result.runs} ${result.runs === 1 ? "run" : "runs"} each`,
    ...credit("answers by", writers),
    ...credit("graded by", graders),
  ];
  const end = `<p><sub>${about.join(" · ")}</sub></p>`;

  const used = [...parts, end].join("\n\n").length;
  if (numbers) parts.push(renderChangedCases(cases, space - used));
  return [...parts, end].join("\n\n");
}

/** How many runs a check that can stop early used, and why. */
function explainRuns(
  { runs, verdict }: ComparisonResult,
  most: number,
): string {
  if (runs === most) {
    return `- **Runs:** used all ${most}, because the result was not clear sooner`;
  }
  const why =
    verdict.verdict === "Worse"
      ? "the drop was already clear"
      : verdict.verdict === "Better"
        ? "the gain was already clear"
        : "a drop as big as your limit was already unlikely";
  return `- **Runs:** stopped after ${runs} of ${most}, because ${why}`;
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

/** Names the models as the provider returned them. It may return no name. */
function credit(what: string, models: (string | null)[]): string[] {
  return models.flatMap((model) =>
    model === null ? [] : [`${what} ${code(model)}`],
  );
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
  const changed = changedCases(
    runResults(cases.map((c) => c.old)),
    runResults(cases.map((c) => c.new)),
  ).flatMap(({ index, change }) => {
    const compared = cases[index];
    if (!compared) return [];
    const { name } = compared.testCase;
    return [
      {
        ...compared,
        name: `Case ${index + 1}${name ? `: ${name}` : ""}`,
        change,
      },
    ];
  });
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
  return `<details><summary>${code(compared.name)} passed ${countPassed(compared.old)} before, ${countPassed(compared.new)} now</summary>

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
