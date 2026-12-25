import type { Verdict } from "../../src/core/verdict.ts";
import { DROP_LIMIT } from "../noise-test/spread.ts";
import {
  BIGGEST_OK_DROP,
  type ComparedVersion,
  compareVersions,
  isRealButSmall,
  passRate,
  type Rates,
  resample,
  SMALLER_CHECK,
} from "./analysis.ts";
import { findProblems } from "./rehearsal.ts";
import {
  describeQuestion,
  type SavedRun,
  type TestedRound,
  TRIES,
} from "./saved.ts";
import type { Kind, PromptVersion } from "./versions.ts";

const limits = ({ settings }: SavedRun) => `### Limits

- It covers ${settings.versions.length} versions of one prompt, for one task, with one writing model and one grader.
- The code changes are public, so the models may have seen them in training.
- The grader makes mistakes too. [The grader test](../grader-test/README.md) measures how many.
- The breaks were written by us, and had to show in a small rehearsal. Real ones may be harder to see.
- The grader missed the grader test's bar of 90% on what changed. Of the messages in its final test, it accepted 305 of 306 that people found clear, and caught 58 of 68 that they found vague. Of the vague ones written by AI, as here, it caught 37 of 41.
- The scoring was changed once, after the rehearsal had started but before its results were looked at. At first, a message also had to name something from the change, checked by code. In the grader test's final messages, that caught 66 of the 68 vague ones, but accepted only 254 of the 306 clear ones. The project's owner chose the grader alone. The check is still shown, but doesn't count.
- A message isn't asked to explain why the change was made, because a code change seldom shows it.
- The rates over many draws reuse the same few runs, so they can easily be some points off. They are estimates for this prompt and these cases, not general facts.`;

export interface NoteOptions {
  /** How many comparisons to draw for each rate. */
  resamples: number;
  /** The code files that differ from a commit, or undefined if it is unknown. */
  changedSince: (commit: string) => string | undefined;
}

/** Builds the note from saved results only. An unfinished run gets no results. */
export async function writeNote(
  tested: TestedRound[],
  options: NoteOptions,
): Promise<string> {
  const newestFirst = tested.toReversed();
  const sections: string[] = [];
  for (const { number, main } of newestFirst) {
    if (!main) continue;
    sections.push(`## Main run, round ${number}`);
    if (main.isFinished) sections.push(...(await mainSection(main, options)));
    else sections.push(progress(main));
  }
  for (const { number, change, rehearsal } of newestFirst) {
    if (!rehearsal) continue;
    sections.push(`## Rehearsal, round ${number}`, change);
    sections.push(
      ...(rehearsal.isFinished
        ? rehearsalSection(rehearsal)
        : [progress(rehearsal)]),
    );
  }
  return `${[
    "# Main experiment",
    "Generated from the saved results. It tests CryWolf's verdict on versions of one prompt, some of them broken on purpose.",
    ...sections,
  ].join("\n\n")}\n`;
}

async function mainSection(
  saved: SavedRun,
  { resamples, changedSince }: NoteOptions,
): Promise<string[]> {
  const { versions, cases } = saved.settings;
  const compared = await compareVersions(saved);
  const ofKind = (...kinds: Kind[]) =>
    compared.filter(({ version }) => kinds.includes(version.kind));
  const breaks = ofKind("small", "obvious");
  const smaller = Math.min(SMALLER_CHECK, cases.length);
  const rates = (version: PromptVersion | undefined, size: number) =>
    resample(saved, version, { cases: size, times: resamples });
  return [
    describeRun(saved),
    ...codeWarning(changedSince(saved.settings.commit)),
    ...leftOut(saved),
    "### Each version against the original",
    comparisonTable(compared),
    `"Fails" means the check fails. A real drop under the ${BIGGEST_OK_DROP}-point limit only warns. The two simple rules use the same answers, so they need as many calls. Failed tries aren't counted.`,
    "### Planted breaks",
    `Of ${breaks.length} breaks, CryWolf ${describeCaught(breaks)}. "Fail on any drop" failed ${count(breaks, ({ anyDropFails }) => anyDropFails)}, and "fail on a ${DROP_LIMIT}-point drop" ${count(breaks, ({ limitDropFails }) => limitDropFails)}.`,
    "### False alarms",
    `The original ran against ${ofKind("same").length} identical copies with fresh answers. CryWolf ${describeCaught(ofKind("same"))}. "Fail on any drop" failed ${count(ofKind("same"), ({ anyDropFails }) => anyDropFails)}, and "fail on a ${DROP_LIMIT}-point drop" ${count(ofKind("same"), ({ limitDropFails }) => limitDropFails)}.`,
    `That is too few to give a rate. So we also drew ${resamples.toLocaleString("en")} comparisons of the prompt with itself, each time with other runs of the original and its copies, and other cases when fewer than ${cases.length} are used:`,
    ratesTable(
      [...new Set([smaller, cases.length])].map((size) => ({
        name: "The same prompt",
        rates: rates(undefined, size),
      })),
    ),
    "### How often a smaller check would catch each version",
    `The same way, each version against random runs of the original and its copies, with ${smaller} of the ${cases.length} cases each time. Every draw uses the version's same ${saved.settings.runs} runs, so these rates hold for this one set of answers. Another set could give quite different ones.`,
    ratesTable(
      versions
        .filter(({ kind }) => kind !== "original" && kind !== "same")
        .map((version) => ({
          name: version.name,
          rates: rates(version, smaller),
        })),
    ),
    "### Stopping early",
    earlyTable(compared),
    "### What the grader said",
    questionTable(saved),
    "### Cost",
    costSection(saved),
    limits(saved),
  ];
}

function rehearsalSection(saved: SavedRun): string[] {
  const problems = findProblems(saved);
  return [
    describeRun(saved),
    ...leftOut(saved),
    questionTable(saved),
    problems.length === 0
      ? "**Ready for the main run.** The prompts behave as planned, by the rule in `rehearsal.ts`."
      : `**Not ready for the main run.**\n\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    costSection(saved),
  ];
}

function progress(saved: SavedRun): string {
  const planned = saved.places().length;
  const graded = saved.outcomes.filter(({ type }) => type === "graded").length;
  return `Not finished: ${graded.toLocaleString("en")} of ${planned.toLocaleString("en")} answers graded.`;
}

function describeRun({ settings, outcomes }: SavedRun): string {
  const names = (type: "written" | "graded") =>
    [
      ...new Set(
        outcomes.flatMap((outcome) =>
          outcome.type === type ? [outcome.model ?? "no name"] : [],
        ),
      ),
    ]
      .map((name) => `\`${name}\``)
      .join(" and ");
  return [
    `- ${settings.versions.length} versions, ${settings.cases.length} cases, ${settings.runs} run${settings.runs === 1 ? "" : "s"} each`,
    `- Written by \`${settings.writer}\`, which returned the name ${names("written")}`,
    `- Graded by \`${settings.grader}\`, which returned the name ${names("graded")}`,
    ...(settings.graderExtraBody
      ? [
          `- Sent with every request to the grader: \`${JSON.stringify(settings.graderExtraBody)}\``,
        ]
      : []),
    ...(settings.graderMaxTokens
      ? [
          `- Room for each of the grader's replies: up to ${settings.graderMaxTokens.toLocaleString("en")} tokens`,
        ]
      : []),
    ...(settings.graderAccepted
      ? [
          `- **The grader missed the bar in the grader test.** ${settings.graderAccepted}`,
        ]
      : []),
    `- Started on ${settings.startedAt.slice(0, 10)} from commit \`${settings.commit}\``,
    `- Checked by code, but not counted: ${settings.nameCheck}`,
    ...settings.questions.map(
      ({ text, isCounted }) =>
        `- Asked${isCounted ? "" : ", but not counted"}: "${text}"`,
    ),
    ...(settings.questions.every(({ isCounted }) => isCounted)
      ? []
      : [
          "- The grader is asked the same questions together as in the grader test, because its accuracy was only measured that way. Only the counted ones decide whether a message passes.",
        ]),
  ].join("\n");
}

/** The run used one commit, but the verdicts are worked out by today's code. */
function codeWarning(changed: string | undefined): string[] {
  if (changed === "") return [];
  return [
    changed === undefined
      ? "**These numbers may come from other code than the run used**, because its commit can't be found here."
      : "**Some code has changed since the run**, so these numbers may differ from those its own code gives.",
  ];
}

function leftOut(saved: SavedRun): string[] {
  const lost = saved.places().filter((place) => !saved.answer(place).graded);
  const missing = lost.length;
  if (missing === 0) return [];
  const byVersion = saved.settings.versions.flatMap(({ id, name }) => {
    const own = count(lost, ({ version }) => version === id);
    return own > 0 ? [`${name}: ${own}`] : [];
  });
  return [
    `${missing} answer${missing === 1 ? "" : "s"} could not be written or graded in ${TRIES} tries, so the results leave ${missing === 1 ? "it" : "them"} out. By version: ${byVersion.join(", ")}.`,
  ];
}

function comparisonTable(compared: ComparedVersion[]): string {
  return `| Version | Pass rate, original | Pass rate, version | Change | 95% interval | CryWolf | Any drop | ${DROP_LIMIT}-point drop | Calls |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${compared
  .map(({ version, verdict, anyDropFails, limitDropFails, calls }) => {
    const { numbers } = verdict;
    const cells = numbers
      ? [
          `${numbers.oldPassRate.toFixed(1)}%`,
          `${numbers.newPassRate.toFixed(1)}%`,
          points(numbers.change),
          `${points(numbers.interval.low)} to ${points(numbers.interval.high)}`,
        ]
      : ["", "", "", ""];
    return `| ${[version.name, ...cells, describeVerdict(verdict), failsOrPasses(anyDropFails), failsOrPasses(limitDropFails), calls.toLocaleString("en")].join(" | ")} |`;
  })
  .join("\n")}`;
}

function describeVerdict({ verdict, check }: Verdict): string {
  const effect = { pass: "passes", warn: "warns", fail: "fails" }[check];
  return `${verdict}, ${effect}`;
}

/** Keeps drops that only warn, and results that are Incomplete, apart from the rest. */
function describeCaught(compared: ComparedVersion[]): string {
  const failed = count(compared, ({ verdict }) => verdict.check === "fail");
  const warned = count(compared, ({ verdict }) => isRealButSmall(verdict));
  const incomplete = count(
    compared,
    ({ verdict }) => verdict.verdict === "Incomplete",
  );
  const parts = [
    `failed ${failed}`,
    `only warned about a real drop in ${warned}`,
    `called no drop real in ${compared.length - failed - warned - incomplete}`,
    ...(incomplete > 0 ? [`couldn't judge ${incomplete}`] : []),
  ];
  return `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}`;
}

function ratesTable(rows: { name: string; rates: Rates }[]): string {
  return `| Version | Cases | CryWolf fails | CryWolf only warns of a real drop | Fail on any drop | Fail on a ${DROP_LIMIT}-point drop |
| --- | --- | --- | --- | --- | --- |
${rows
  .map(
    ({ name, rates: { cases, fails, onlyWarns, anyDrop, limitDrop } }) =>
      `| ${[name, cases, ...[fails, onlyWarns, anyDrop, limitDrop].map(percent)].join(" | ")} |`,
  )
  .join("\n")}`;
}

function earlyTable(compared: ComparedVersion[]): string {
  return `What the same answers would have given with \`stop_early\`:

| Version | All runs | Stopping early | Calls | Calls stopping early |
| --- | --- | --- | --- | --- |
${compared
  .map(
    ({ version, verdict, calls, stoppingEarly }) =>
      `| ${[version.name, describeVerdict(verdict), describeVerdict(stoppingEarly.verdict), calls.toLocaleString("en"), stoppingEarly.calls.toLocaleString("en")].join(" | ")} |`,
  )
  .join("\n")}`;
}

/** The share of yes for the code check and each question, which shows what a break broke. */
function questionTable(saved: SavedRun): string {
  const { versions, questions } = saved.settings;
  const header = [
    "Version",
    "Passed",
    "Names something (not counted)",
    ...questions.map(describeQuestion),
  ];
  return `| ${header.join(" | ")} |
|${" --- |".repeat(header.length)}
${versions
  .map((version) => {
    const answers = saved.outcomes.flatMap((outcome) =>
      outcome.type === "graded" && outcome.version === version.id
        ? [[outcome.namesTheChange, ...outcome.answers]]
        : [],
    );
    const yes = ["names", ...questions].map((_, q) =>
      answers.length === 0
        ? ""
        : percent(answers.filter((each) => each[q]).length / answers.length),
    );
    const passed = passRate(saved, version);
    return `| ${[version.name, passed === undefined ? "" : percent(passed / 100), ...yes].join(" | ")} |`;
  })
  .join("\n")}`;
}

function costSection(saved: SavedRun): string {
  const each = saved.neuronsPerAnswer;
  if (each === undefined) return "The cost isn't known.";
  return `${Math.round(saved.neurons).toLocaleString("en")} Neurons in total, or ${each.toFixed(2)} for each answer written and graded.`;
}

function count<T>(items: T[], matches: (item: T) => boolean): number {
  return items.filter(matches).length;
}

function failsOrPasses(fails: boolean): string {
  return fails ? "fails" : "passes";
}

function points(value: number): string {
  // Avoids "-0.0".
  return (Math.round(value * 10) / 10 + 0).toFixed(1);
}

function percent(share: number): string {
  return `${(100 * share).toFixed(1)}%`;
}
