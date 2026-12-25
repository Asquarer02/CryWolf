import {
  type Agreement,
  type Judgement,
  measureAgreement,
} from "../../src/core/agreement.ts";
import { ROUNDS as EXPERIMENT_ROUNDS, SIZES } from "../experiment/versions.ts";
import type { Message } from "../study-data/label.ts";
import {
  costPerGrading,
  type Grading,
  isFinished,
  type TestedRound,
  TRIES,
} from "./results.ts";
import { askedIn, QUESTION_ORDER, type Question } from "./rounds.ts";
import type { StudyGrader } from "./study-graders.ts";

/** The bar for every group, fixed before the first real run. */
const GOOD_ENOUGH = 0.9;
/** On the study's 0-4 scale, 2 is the middle, which its raters' labels leave out. */
const MIDDLE_SCORE = 2;

/** What the main experiment makes, and the size of its code changes. */
const EXPERIMENT_ANSWERS =
  SIZES.main.cases *
  SIZES.main.runs *
  (EXPERIMENT_ROUNDS.at(-1)?.versions.length ?? 0);
const SHORT_DIFF = 1500;
/** Measured in the noise test. */
const NEURONS_PER_MESSAGE = 0.85;

const LIMITS = `Limits:

- "Yes" for avoiding inventions is assumed, not rated: raters only agreed that those messages describe the change.
- Every planted mistake is a whole sentence from a fixed list. Subtler ones, such as a wrong name or number, are not tested.
- Only messages that raters clearly agreed on are used, so harder ones are left out.
- Some groups are small, so read the intervals too.`;

const NAMES = {
  saysWhat: "Says what changed",
  explainsWhy: "Explains why",
  avoidsInventing: "Avoids inventing things",
};
const WRITERS = { developer: "developer", ai: "AI" };

interface Group {
  question: Question;
  writer: Message["writer"];
  label: boolean;
  agreement: Agreement;
  /** Messages with this label that got no grading. */
  ungraded: number;
}

/** Builds the note from saved results only. An unfinished round gets no result. */
export function writeNote(
  tested: TestedRound[],
  studyGraders: StudyGrader[],
): string {
  const ofUse = (use: string) =>
    tested.filter(({ results }) => results.use === use);
  return `${[
    "# Grader test",
    "Generated from the saved results. It compares the grader's yes/no answers with the study's human ratings, and with the mistakes we planted.",
    `The rule, fixed before the first real run: a question is good enough if the grader is right at least ${GOOD_ENOUGH * 100}% of the time in all four groups, which are "yes" and "no" answers for developer and AI messages. If any group is below that, the question or the grader is dropped or replaced.`,
    ...(ofUse("final").length > 1
      ? [
          "The final test ran more than once, on the same commits. Repeated tries make a pass less convincing.",
        ]
      : []),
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
    askedIn(round.results.questions)
      .map((question) => `- ${verdict(question, groups)}`)
      .join("\n"),
    accuracyTable(groups),
    ...leftOut(round),
    LIMITS,
    "### Compared with the study's own AI graders",
    ...(studyGraders.length === 0
      ? ["Not compared, because their scores couldn't be read."]
      : [
          studyTable(round, studyGraders),
          `These are the developer messages of the final test, because the study's graders scored no others. The ${studyGraders.length} shown answered both questions in one call, as ours does. Their scores go from 0 to 4 and are the average of three gradings, while ours is a single yes or no. We count an average above ${MIDDLE_SCORE} as a yes.`,
        ]),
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
  const { grader, questions, extraBody, maxTokens } = results;
  const models = [
    ...new Set(results.gradings.map(({ model }) => model ?? "no name")),
  ];
  return [
    change,
    "",
    `- Grader: \`${grader}\`, which returned the name ${models.map((name) => `\`${name}\``).join(" and ")}`,
    ...(extraBody
      ? [`- Sent with every request: \`${JSON.stringify(extraBody)}\``]
      : []),
    ...(maxTokens
      ? [
          `- Room for each reply: up to ${maxTokens.toLocaleString("en")} tokens`,
        ]
      : []),
    `- Started on ${results.startedAt.slice(0, 10)}`,
    ...QUESTION_ORDER.map((key) =>
      questions[key] === undefined
        ? `- ${NAMES[key]}: dropped`
        : `- ${NAMES[key]}: "${questions[key]}"`,
    ),
  ].join("\n");
}

function leftOut({ results, messages }: TestedRound): string[] {
  const count = messages.length - results.gradings.length;
  if (count === 0) return [];
  return [
    `${count} message${count === 1 ? "" : "s"} got no usable grading in ${TRIES} tries, so the counts leave ${count === 1 ? "it" : "them"} out.`,
  ];
}

/** Keeps the writers apart, and yes and no, so that an average can't hide a weakness. */
function measureGroups(round: TestedRound): Group[] {
  const judged = judgements(round);
  const graded = new Set(round.results.gradings.map(({ message }) => message));
  return askedIn(round.results.questions).flatMap((question) =>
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
        ungraded: round.messages.filter(
          (message) =>
            message.writer === writer &&
            message.answers[question] === label &&
            !graded.has(message.id),
        ).length,
      })),
    ),
  );
}

function judgements({ results, messages }: TestedRound) {
  const byId = new Map(messages.map((message) => [message.id, message]));
  return results.gradings.flatMap(({ message: id, answers }) => {
    const message = byId.get(id);
    if (!message) throw new Error(`The study data has no message ${id}.`);
    return askedIn(results.questions).flatMap((question, n) => {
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

/** The questions that passed the bar in this round's test. */
export function goodQuestions(round: TestedRound): Question[] {
  const groups = measureGroups(round);
  return askedIn(round.results.questions).filter(
    (question) => rate(question, groups) === "good",
  );
}

function verdict(question: Question, groups: Group[]): string {
  const result = {
    good: "good enough",
    below: `below ${GOOD_ENOUGH * 100}%, drop or replace it`,
    unknown: "can't tell",
  }[rate(question, groups)];
  return `**${NAMES[question]}: ${result}.**`;
}

function rate(
  question: Question,
  groups: Group[],
): "good" | "below" | "unknown" {
  const own = groups.filter((group) => group.question === question);
  const isBelow = own.some(
    ({ agreement: { accuracy } }) => accuracy && accuracy.share < GOOD_ENOUGH,
  );
  // It also has to pass if every message without a grading had gone wrong.
  const isGood = own.every(
    ({ agreement: { accuracy, agreed, labels }, ungraded }) =>
      accuracy && agreed / (labels + ungraded) >= GOOD_ENOUGH,
  );
  if (isBelow) return "below";
  return isGood ? "good" : "unknown";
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
  const asked = askedIn(round.results.questions);
  const row = (name: string, judged: Judgement[]) => {
    const cells = (["saysWhat", "explainsWhy"] as const).flatMap((question) =>
      [true, false].map((label) => {
        if (!asked.includes(question)) return "dropped";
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
  const all = costPerGrading(results.gradings, results.failed);
  const short = costPerGrading(
    results.gradings.filter(isShort),
    results.failed.filter(isShort),
  );
  if (all === undefined) return "The cost isn't known.";
  const lines = [
    `- Per grading: ${all.toFixed(2)} Neurons${tokensPerGrading(results.gradings)}`,
  ];
  if (short !== undefined) {
    const total = EXPERIMENT_ANSWERS * (short + NEURONS_PER_MESSAGE);
    lines.push(
      `- Per grading of a code change of up to ${SHORT_DIFF.toLocaleString("en")} characters: ${short.toFixed(2)} Neurons`,
      `- The main experiment's ${EXPERIMENT_ANSWERS.toLocaleString("en")} messages and gradings would then use about ${Math.round(total).toLocaleString("en")} Neurons, with ${NEURONS_PER_MESSAGE} per message written, as in the noise test`,
    );
  }
  return lines.join("\n");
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
