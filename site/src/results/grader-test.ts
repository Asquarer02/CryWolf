import note from "../../../lab/grader-test/note.md?raw";
import { find, section, table } from "./notes.ts";

const test = section(note, "## Final test, round");

export interface Accuracy {
  question: string;
  writer: string;
  /** Such as "105 of 106 (99.1%)", for the messages people said yes to. */
  yes: string;
  no: string;
}

const groups = table(test, [
  "Question",
  "Messages by",
  "Right answer",
  "Grader agreed",
  "Accuracy",
]);

/** How often the grader agreed with people. */
export const accuracy = groups
  .filter((group) => group["Right answer"] === "yes")
  .map((group): Accuracy => {
    const { Question: question, "Messages by": writer } = group;
    const no = groups.find(
      (other) =>
        other.Question === question &&
        other["Messages by"] === writer &&
        other["Right answer"] === "no",
    );
    if (!no) throw new Error(`The note has no "no" answers for ${question}.`);
    return { question, writer, yes: score(group), no: score(no) };
  });

function score(group: { "Grader agreed": string; Accuracy: string }): string {
  return `${group["Grader agreed"]} (${group.Accuracy})`;
}

/** Our grader first, then the study's own, on the developers' messages. */
export const graders = table(section(test, "### Compared with the study"), [
  "Grader",
  "Says what, yes",
  "Says what, no",
  "Explains why, yes",
  "Explains why, no",
]).map(({ Grader: name, ...scores }) => ({
  name,
  scores: Object.values(scores),
}));

/** In percent, in every group. */
const [bar = ""] = find(note, /right at least (\d+)% of the time/);
export const passBar = Number(bar);

export const studyGraders = graders.slice(1);
export const goodStudyGraders = studyGraders.filter(({ scores }) =>
  scores.every((text) => Number(find(text, /\(([\d.]+)%\)/)[0]) >= passBar),
);
