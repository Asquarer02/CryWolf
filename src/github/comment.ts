import {
  type CheckedCase,
  type CheckResult,
  passed,
  type Run,
} from "../core/check.ts";
import type { Verdict } from "../core/verdict.ts";
import type { PromptSetup } from "./changed-prompts.ts";

/** GitHub refuses comments over 65,536 characters. */
const LONGEST_COMMENT = 60_000;
const LONGEST_ANSWER = 1000;
const LONGEST_LABEL = 200;

const ICONS = { pass: "✅", warn: "⚠️", fail: "❌" };

export const NO_CHANGES = `## CryWolf

No prompt changes are left in this pull request, so there is nothing to check.`;

/** One changed prompt. A new prompt has no result, as there was nothing to compare. */
export interface Outcome {
  setup: PromptSetup;
  result?: CheckResult;
}

export function renderComment(outcomes: Outcome[], commit: string): string {
  const footer = `<p><sub>Checked at ${commit}</sub></p>`;
  const space = (LONGEST_COMMENT - footer.length) / outcomes.length;
  const sections = outcomes.map(({ setup, result }) =>
    result ? renderResult(setup, result, space) : renderNewPrompt(setup),
  );
  return [...sections, footer].join("\n\n");
}

/** The verdict in one line, for the log. */
export function summarise(prompt: string, { verdict }: CheckResult): string {
  const { numbers } = verdict;
  const change = numbers
    ? ` (${percent(numbers.oldPassRate)} before, ${percent(numbers.newPassRate)} now)`
    : "";
  return `${prompt}: ${verdict.verdict}${change}`;
}

function renderNewPrompt({ config }: PromptSetup): string {
  return `## CryWolf: nothing to compare

<p>${code(config.prompt)} is new, so there is no old version to compare it with.</p>`;
}

function renderResult(
  { config }: PromptSetup,
  result: CheckResult,
  space: number,
): string {
  const { verdict, cases, calls, failedCalls } = result;
  const limit = config.biggest_ok_drop;
  const parts = [
    `## ${ICONS[verdict.check]} CryWolf: ${verdict.verdict}`,
    `<p>${code(config.prompt)}: ${explain(verdict, limit)}</p>`,
  ];

  const { numbers } = verdict;
  if (numbers) {
    const { low, high } = numbers.interval;
    const detectable = numbers.smallestDetectableDrop;
    parts.push(
      `| | Old prompt | New prompt |
| --- | --- | --- |
| Pass rate | ${percent(numbers.oldPassRate)} | ${percent(numbers.newPassRate)} |`,
      `- **Difference:** ${signed(numbers.change)} points (95% interval: ${signed(low)} to ${signed(high)})
- **Smallest drop this check can detect:** ${
        detectable === null
          ? "none. Even a complete collapse could be missed, because there are too few cases or the old prompt hardly ever passed"
          : `${rounded(detectable)} points`
      }
- **Your limit:** ${rounded(limit)} points`,
    );
  }
  if (failedCalls.length > 0) {
    parts.push(
      `${failedCalls.length} of ${calls} model calls failed. They are left out, not counted as failed answers. The log says why.`,
    );
  }

  const models = new Set(
    cases.flatMap((c) => [...c.old, ...c.new]).map((run) => run.answer.model),
  );
  models.delete(null);
  const about = [
    `${cases.length} cases`,
    `${config.runs} runs each`,
    ...[...models].map((model) => `answers by ${code(String(model))}`),
  ];
  const end = `<p><sub>${about.join(" · ")}</sub></p>`;

  const used = [...parts, end].join("\n\n").length;
  if (numbers) parts.push(renderChangedCases(cases, space - used));
  return [...parts, end].join("\n\n");
}

function explain({ verdict, check, numbers }: Verdict, limit: number): string {
  const yourLimit = `your limit of ${rounded(limit)} points`;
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
        ? `${real} It could be larger than your limit: the 95% interval reaches ${signed(low)} points.`
        : real;
    }
    case "Not enough tests":
      return `these results can't rule out a drop as big as ${yourLimit}. More cases would help most.`;
    case "Incomplete":
      return "too many model calls failed to compare the prompts.";
  }
}

/** The biggest drops first, then the gains, for as long as they fit. */
function renderChangedCases(cases: CheckedCase[], space: number): string {
  const changed = cases
    .map((checked, index) => ({
      ...checked,
      name: `Case ${index + 1}${checked.testCase.name ? `: ${checked.testCase.name}` : ""}`,
      change: passShare(checked.new) - passShare(checked.old),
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
    const block = renderCase(each);
    if (block.length > left) break;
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
  checked: CheckedCase & { name: string; change: number },
): string {
  const dropped = checked.change < 0;
  return `<details><summary>${code(checked.name)} passed ${count(checked.old)} before, ${count(checked.new)} now</summary>

${renderAnswer("Old", checked.old, dropped)}

${renderAnswer("New", checked.new, !dropped)}

</details>`;
}

/** Shows one answer that explains the change: a pass from the better side, a failure from the other. */
function renderAnswer(side: string, runs: Run[], showPass: boolean): string {
  const run = runs.find((r) => passed(r) === showPass);
  if (!run) return "";
  const problems = run.problems.map((p) => code(p)).join(", ");
  return `<p>${side} prompt, an answer that ${showPass ? "passed" : `failed. It ${problems}`}:</p>

<pre>${escapeText(shorten(run.answer.text, LONGEST_ANSWER))}</pre>`;
}

function count(runs: Run[]): string {
  return `${runs.filter(passed).length} of ${runs.length}`;
}

function passShare(runs: Run[]): number {
  return runs.filter(passed).length / runs.length;
}

/** A short piece of untrusted text on one line. GitHub makes no links inside `<code>`. */
function code(text: string): string {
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

function shorten(text: string, longest: number): string {
  const characters = [...text];
  return characters.length > longest
    ? `${characters.slice(0, longest).join("")}…`
    : text;
}

function percent(value: number): string {
  return `${rounded(value)}%`;
}

function signed(value: number): string {
  const size = rounded(Math.abs(value));
  if (size === "0") return size;
  return `${value < 0 ? "−" : "+"}${size}`;
}

function rounded(value: number): string {
  return String(Math.round(value * 10) / 10);
}
