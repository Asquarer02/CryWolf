import note from "../../../lab/grader-test/note.md?raw";
import { find, section, table } from "./notes.ts";

const test = section(note, "## Final test, round");

export interface Score {
  /** Such as "105 of 106". */
  agreed: string;
  /** Such as "99.1%". */
  share: string;
}

interface Accuracy {
  question: string;
  writer: string;
  /** For messages where the right answer is yes. */
  yes: Score;
  no: Score;
}

const groups = table(test, [
  "Question",
  "Messages by",
  "Right answer",
  "Grader agreed",
  "Accuracy",
]);

/** How often the grader was right. */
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

function score(group: { "Grader agreed": string; Accuracy: string }): Score {
  return { agreed: group["Grader agreed"], share: group.Accuracy };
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
