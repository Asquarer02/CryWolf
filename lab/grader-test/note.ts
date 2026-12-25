import {
  type Agreement,
  type Judgement,
  measureAgreement,
} from "../../src/core/agreement.ts";
import type { Message } from "../study-data/label.ts";
import {
  type Grading,
  isFinished,
  QUESTION_ORDER,
  type TestedRound,
  TRIES,
} from "./grader-test.ts";
import type { StudyGrader } from "./study-graders.ts";

/** The bar for every group, fixed before the first real run. */
const GOOD_ENOUGH = 0.9;
/** On the study's 0-4 scale, 2 is the middle, which its raters' labels leave out. */
const MIDDLE_SCORE = 2;

/** What the main experiment makes, and the size of its code changes. */
const EXPERIMENT_ANSWERS = 1440;
const SHORT_DIFF = 1500;
/** Measured in the noise test. */
const NEURONS_PER_MESSAGE = 0.85;

const NAMES = {
  saysWhat: "Says what changed",
  explainsWhy: "Explains why",
  avoidsInventing: "Avoids inventing things",
};
const WRITERS = { developer: "developer", ai: "AI" };

type Question = (typeof QUESTION_ORDER)[number];
interface Group {
  question: Question;
  writer: Message["writer"];
  label: boolean;
  agreement: Agreement;
}

/** Builds the note from saved results only. An unfinished round gets no result. */
export function writeNote(
  tested: TestedRound[],
  studyGraders: StudyGrader[],
): string {
  const ofUse = (use: string) =>
    tested.filter(({ results }) => results.settings.use === use);
  return `${[
    "# Grader test",
    "Generated from the saved results. It compares the grader's yes/no answers with the study's human ratings, and with the mistakes we planted.",
    `The rule, fixed before the first real run: a question is good enough if the grader is right at least ${GOOD_ENOUGH * 100}% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. If any group is below that, the question or the grader is dropped or replaced.`,
    ...ofUse("final").flatMap((round) => finalSection(round, studyGraders)),
    ...ofUse("wording").flatMap(wordingSection),
  ].join("\n\n")}\n`;
}

function finalSection(
  round: TestedRound,
  studyGraders: StudyGrader[],
): string[] {
  const title = `## Final test, round ${round.number}`;
  if (!isFinished(round)) return [title, progress(round)];
  const groups = measureGroups(round);
  return [
    title,
    describeRound(round),
    QUESTION_ORDER.map((question) => `- ${verdict(question, groups)}`).join(
      "\n",
    ),
    accuracyTable(groups),
    `"Yes" for "${NAMES.avoidsInventing}" is assumed, not rated by people.`,
    ...leftOut(round),
    `### Compared with the study's own AI graders`,
    studyTable(round, studyGraders),
    `These are the developer messages of the final test, because the study's graders scored no others. Their scores go from 0 to 4 and are the average of three gradings, while ours is a single yes or no. We count an average above ${MIDDLE_SCORE} as a yes.`,
    "### Cost",
    costSection(round),
  ];
}

function wordingSection(round: TestedRound): string[] {
  const title = `## Wording, round ${round.number}`;
  if (!isFinished(round)) return [title, progress(round)];
  return [
    title,
    describeRound(round),
    accuracyTable(measureGroups(round)),
    ...leftOut(round),
    costSection(round),
  ];
}

function progress({ results, messages }: TestedRound): string {
  return `Not finished: ${results.gradings.length} of ${messages.length} messages graded.`;
}

function describeRound({ change, results }: TestedRound): string {
  const { grader, questions } = results.settings;
  const models = [
    ...new Set(results.gradings.map(({ model }) => model ?? "no name")),
  ];
  return [
    change,
    "",
    `- Grader: \`${grader}\`, which returned the name ${models.map((name) => `\`${name}\``).join(" and ")}`,
    `- Started on ${results.startedAt.slice(0, 10)}`,
    ...QUESTION_ORDER.map((key) => `- ${NAMES[key]}: "${questions[key]}"`),
  ].join("\n");
}

function leftOut({ results, messages }: TestedRound): string[] {
  const count = messages.length - results.gradings.length;
  if (count === 0) return [];
  return [
    `${count} message${count === 1 ? "" : "s"} got no readable grading in ${TRIES} tries, so the counts leave ${count === 1 ? "it" : "them"} out.`,
  ];
}

/** Keeps the writers apart, and yes and no, so that an average can't hide a weakness. */
function measureGroups(round: TestedRound): Group[] {
  const judged = judgements(round);
  return QUESTION_ORDER.flatMap((question) =>
    (["developer", "ai"] as const).flatMap((writer) =>
      [true, false].map((label) => ({
        question,
        writer,
        label,
        agreement: agreementOn(
          judged
            .filter(({ message }) => message.writer === writer)
            .map(({ judgement }) => judgement),
          question,
          label,
        ),
      })),
    ),
  );
}

function judgements({ results, messages }: TestedRound) {
  const byId = new Map(messages.map((message) => [message.id, message]));
  return results.gradings.flatMap(({ message: id, answers }) => {
    const message = byId.get(id);
    if (!message) throw new Error(`The study data has no message ${id}.`);
    return QUESTION_ORDER.flatMap((question, n) => {
      const label = message.answers[question];
      const graderSaid = answers[n];
      return label === undefined || graderSaid === undefined
        ? []
        : [{ message, judgement: { question, label, graderSaid } }];
    });
  });
}

function agreementOn(
  judged: Judgement[],
  question: Question,
  label: boolean,
): Agreement {
  const found = measureAgreement(judged).find((q) => q.question === question);
  return found?.[label ? "yes" : "no"] ?? { agreed: 0, labels: 0 };
}

function verdict(question: Question, groups: Group[]): string {
  const shares = groups
    .filter((group) => group.question === question)
    .map(({ agreement }) => agreement.accuracy?.share);
  const result = shares.some(
    (share) => share !== undefined && share < GOOD_ENOUGH,
  )
    ? `below ${GOOD_ENOUGH * 100}%, drop or replace it`
    : shares.includes(undefined)
      ? "can't tell"
      : "good enough";
  return `**${NAMES[question]}: ${result}.**`;
}

function accuracyTable(groups: Group[]): string {
  return `| Question | Messages by | Right answer | Grader agreed | Accuracy | 95% interval |
| --- | --- | --- | --- | --- | --- |
${groups
  .map(({ question, writer, label, agreement }) => {
    const { agreed, labels, accuracy } = agreement;
    const measured = accuracy
      ? `${percent(accuracy.share)} | ${percent(accuracy.low)} to ${percent(accuracy.high)}`
      : "too few to say | ";
    return `| ${NAMES[question]} | ${WRITERS[writer]} | ${label ? "yes" : "no"} | ${agreed} of ${labels} | ${measured} |`;
  })
  .join("\n")}`;
}

function studyTable(round: TestedRound, studyGraders: StudyGrader[]): string {
  const ours = judgements(round).filter(
    ({ message }) => message.writer === "developer",
  );
  const rated = ours.filter(
    ({ judgement }) => judgement.question !== "avoidsInventing",
  );
  const theirs = ({ name, scores }: StudyGrader) =>
    rated.map(({ message, judgement }): Judgement => {
      const score = scores.get(message.commit);
      if (!score) throw new Error(`${name} has no score for ${message.id}.`);
      const question = judgement.question as "saysWhat" | "explainsWhy";
      return { ...judgement, graderSaid: score[question] > MIDDLE_SCORE };
    });
  const row = (name: string, judged: Judgement[]) => {
    const cells = (["saysWhat", "explainsWhy"] as const).flatMap((question) =>
      [true, false].map((label) => {
        const { agreed, labels, accuracy } = agreementOn(
          judged,
          question,
          label,
        );
        const share = accuracy ? ` (${percent(accuracy.share)})` : "";
        return `${agreed} of ${labels}${share}`;
      }),
    );
    return `| ${name} | ${cells.join(" | ")} |`;
  };
  return `| Grader | Says what, yes | Says what, no | Explains why, yes | Explains why, no |
| --- | --- | --- | --- | --- |
${[
  row(
    "**CryWolf's grader**",
    rated.map(({ judgement }) => judgement),
  ),
  ...studyGraders.map((grader) => row(grader.name, theirs(grader))),
].join("\n")}`;
}

function costSection({ results, messages }: TestedRound): string {
  const diffs = new Map(messages.map(({ id, diff }) => [id, diff]));
  const isShort = ({ message }: { message: string }) =>
    (diffs.get(message)?.length ?? 0) <= SHORT_DIFF;
  const all = costPerGrading(results.gradings, results.unreadable);
  const short = costPerGrading(
    results.gradings.filter(isShort),
    results.unreadable.filter(isShort),
  );
  const lines = [
    `- Per grading: ${all.toFixed(2)} Neurons${tokensPerGrading(results.gradings)}`,
  ];
  if (Number.isFinite(short)) {
    const total = EXPERIMENT_ANSWERS * (short + NEURONS_PER_MESSAGE);
    lines.push(
      `- Per grading of a code change of up to ${SHORT_DIFF.toLocaleString("en")} characters: ${short.toFixed(2)} Neurons`,
      `- The main experiment's ${EXPERIMENT_ANSWERS.toLocaleString("en")} messages and gradings would then use about ${Math.round(total).toLocaleString("en")} Neurons, with ${NEURONS_PER_MESSAGE} per message written, as in the noise test`,
    );
  }
  return lines.join("\n");
}

/** Counts unreadable replies too, because they have to be paid for as well. */
function costPerGrading(
  gradings: Grading[],
  unreadable: { neurons: number }[],
): number {
  const total = [...gradings, ...unreadable].reduce(
    (sum, call) => sum + call.neurons,
    0,
  );
  return total / gradings.length;
}

function tokensPerGrading(gradings: Grading[]): string {
  const tokens = gradings.flatMap((grading) => grading.tokens ?? []);
  if (tokens.length === 0) return "";
  const mean = (values: number[]) =>
    Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  return `, for ${mean(tokens.map(({ input }) => input))} tokens in and ${mean(tokens.map(({ output }) => output))} out on average`;
}

function percent(share: number): string {
  return `${(100 * share).toFixed(1)}%`;
}
