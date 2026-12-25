import { MOST_MISSING_SHARE } from "../core/comparison.ts";
import type { ModelCheck } from "../core/model-check.ts";
import type { NewModel } from "../core/saved-answers.ts";
import type { VerdictNumbers } from "../core/verdict.ts";
import {
  counted,
  detectableDrop,
  difference,
  percent,
} from "../verdict-text.ts";
import type { PromptSetup } from "./changed-prompts.ts";
import {
  code,
  LONGEST_COMMENT,
  renderChangedCases,
  renderFailedCalls,
} from "./comment.ts";

/** What became of the saved answers after the model changed. */
export type Replaced = "replaced" | "call limit" | "failed" | "not retired";

/** One prompt of a weekly run. */
export type ModelOutcome = { setup: PromptSetup } & (
  | {
      check: ModelCheck;
      /** Missing when nothing changed. */
      replaced?: Replaced;
    }
  /** There was nothing to compare with. */
  | { check: undefined; saved: boolean }
);

/** The result in one line, for the log and the alert. */
export function summariseModelCheck(prompt: string, check: ModelCheck): string {
  const { status, isRealChange, numbers } = check;
  if (status === "incomplete" || !numbers) {
    return `${prompt}: too many model calls failed to say whether the model has changed`;
  }
  const rates = `It passed ${percent(numbers.oldPassRate)} before and ${percent(numbers.newPassRate)} now`;
  if (status === "unchanged") {
    return `${prompt}: no sign that the model has changed. ${rates}`;
  }
  const names =
    status === "new model" ? ` ${describeNames(check).join(" ")}` : "";
  return `${prompt}: ${headline(status)}, but the prompt has not.${names} ${rates}, ${isRealChange ? "which is unlikely to be chance" : "so the results show no clear change"}`;
}

/** A pass rate can still move by chance, but a name can't. */
function headline(status: ModelCheck["status"]): string {
  return status === "new model"
    ? "the model has changed"
    : "the model seems to have changed";
}

/** For the page GitHub shows for the run. */
export function renderModelReport(
  outcomes: ModelOutcome[],
  commit: string,
): string {
  const footer = `<p><sub>Checked at ${commit}</sub></p>`;
  const space = (LONGEST_COMMENT - footer.length) / outcomes.length;
  return [
    ...outcomes.map((outcome) => renderOutcome(outcome, space)),
    footer,
  ].join("\n\n");
}

function renderOutcome(outcome: ModelOutcome, space: number): string {
  const { config } = outcome.setup;
  const prompt = code(config.prompt);
  if (!outcome.check) {
    return `## CryWolf: nothing to compare yet

<p>No answers of ${prompt} were saved. ${
      outcome.saved
        ? "This run made and saved them, so the next one can compare."
        : "This run could not save them either. The log says why."
    }</p>`;
  }

  const { check, replaced } = outcome;
  const { status, numbers, cases, calls, failedCalls } = check;
  const failed =
    failedCalls.length > 0
      ? [renderFailedCalls(failedCalls.length, calls)]
      : [];
  if (status === "incomplete" || !numbers) {
    return [
      "## ⚠️ CryWolf: Incomplete",
      `<p>${prompt}: more than ${100 * MOST_MISSING_SHARE}% of the fresh answers are missing or could not be graded, or no case is left to compare. This says nothing about the model. The saved answers stay in use.</p>`,
      ...failed,
    ].join("\n\n");
  }

  const leftOut = cases.length - numbers.cases;
  const parts = [
    status === "unchanged"
      ? "## ✅ CryWolf: no sign of a model change"
      : `## ❌ CryWolf: ${headline(status)}`,
    `<p>${prompt}: ${explain(check)}</p>`,
    renderNumbers(numbers),
    ...failed,
    ...(leftOut > 0
      ? [
          `${counted(leftOut, "case")} left out, because no fresh answer came or none could be graded.`,
        ]
      : []),
    ...(replaced ? [explainReplaced(replaced)] : []),
    `<p><sub>${cases.length} cases · ${config.runs} ${config.runs === 1 ? "run" : "runs"} each</sub></p>`,
  ];
  const used = parts.join("\n\n").length;
  parts.splice(
    -1,
    0,
    renderChangedCases(cases, space - used, {
      old: "Saved answers",
      new: "Fresh answers",
    }),
  );
  return parts.join("\n\n");
}

function explain(check: ModelCheck): string {
  if (check.status === "unchanged") {
    return "the same prompt got about the same results as when its answers were saved. Any difference is small enough to be chance.";
  }
  const rate = check.isRealChange
    ? "The change in the pass rate is unlikely to be chance."
    : "The results show no clear change.";
  const what =
    check.status === "new model"
      ? `nobody changed this prompt, but a model with another name answers or grades now. ${describeNames(check, code).join(" ")}`
      : "nobody changed this prompt, but the model that answers or grades no longer behaves as it did.";
  return `${what} ${rate}`;
}

/** A sentence for the writer and one for the grader, if its name changed. */
function describeNames(
  { newModels: { writer, grader } }: ModelCheck,
  show: (name: string) => string = (name) => name,
): string[] {
  const list = (names: (string | null)[]) =>
    names.map((name) => (name === null ? "no name" : show(name))).join(", ");
  const describe = (what: string, model: NewModel | undefined) =>
    model
      ? [
          `${what} came from ${list(model.before)}, and now from ${list(model.now)}.`,
        ]
      : [];
  return [...describe("Answers", writer), ...describe("Gradings", grader)];
}

function renderNumbers(numbers: VerdictNumbers): string {
  return `| | Saved answers | Fresh answers |
| --- | --- | --- |
| Pass rate | ${percent(numbers.oldPassRate)} | ${percent(numbers.newPassRate)} |

- **Difference:** ${difference(numbers, 0)}
- **Smallest drop this run can detect:** ${detectableDrop(numbers)}`;
}

function explainReplaced(replaced: Replaced): string {
  const retired = "The old saved answers are no longer used.";
  const later =
    "The next push or weekly run makes new ones, and pull requests make their own until then.";
  switch (replaced) {
    case "replaced":
      return `${retired} New ones were made and saved, so pull requests are compared with the model as it is now.`;
    case "call limit":
      return `${retired} max_calls left no room to make new ones in this run. ${later}`;
    case "failed":
      return `${retired} New ones could not be saved. The log says why. ${later}`;
    case "not retired":
      return "GitHub's cache didn't work, so the old saved answers are still in use. Delete the entries that start with `crywolf-answers-` under Actions > Caches, then rerun this workflow.";
  }
}
