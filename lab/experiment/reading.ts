import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { quote } from "../note-parts.ts";
import { inFixedOrder } from "../study-data/fixed-order.ts";
import type { Commit } from "../study-data/label.ts";
import { refuseInsideRepository } from "../study-data/prepare.ts";
import { describeQuestion, SavedMessages, type TestedRound } from "./saved.ts";

/**
 * Writes about 20 answers of the latest run for a person to read: for each
 * version, one that passed and one that failed. The file goes beside the study
 * data, never in the repository, because it shows the code changes.
 */
export function writeReading(
  tested: TestedRound[],
  commits: Map<string, Commit>,
  { studyData, log }: { studyData: string; log: (line: string) => void },
): void {
  refuseInsideRepository(studyData);
  const runs = tested.flatMap(({ number, rehearsal, main }) => {
    const saved = main ?? rehearsal;
    return saved ? { number, saved } : [];
  });
  const newest = runs.at(-1);
  const latest = newest?.saved;
  const messages =
    newest &&
    new SavedMessages(studyData, newest.saved.settings, newest.number);
  const graded = latest
    ? inFixedOrder(
        latest.places(),
        ({ version, run, case: hash }) => `read:${version}:${run}:${hash}`,
      ).flatMap((place) => {
        const { graded } = latest.answer(place);
        return graded ? { place, graded } : [];
      })
    : [];
  if (!latest || !messages || graded.length === 0) {
    throw new Error("There are no graded answers to read yet.");
  }
  const { versions, questions, nameCheck } = latest.settings;
  const chosen = versions.flatMap(({ id, name }) =>
    [true, false].flatMap((passed) => {
      const found = graded.find(
        (each) =>
          each.place.version === id && latest.isPass(each.graded) === passed,
      );
      return found ? { ...found, name } : [];
    }),
  );
  const sections = chosen.map(
    (
      { place, name, graded: { answers, namesTheChange } },
      n,
    ) => `## ${n + 1}. ${name}

The code change (\`${place.case.slice(0, 7)}\`):

${quote(commits.get(place.case)?.diff ?? "")}

The message:

${quote(messages.get(place))}

The code check and the grader said:

- ${nameCheck} (not counted) **${namesTheChange ? "Yes" : "No"}**
${questions.map((question, q) => `- ${describeQuestion(question)} **${answers[q] ? "Yes" : "No"}**`).join("\n")}`,
  );
  const file = join(studyData, "answers-to-read.md");
  writeFileSync(
    file,
    `${[
      "# Answers to read",
      "Do you agree with each yes and no? Don't publish this file: the code changes have no licence for that.",
      ...sections,
    ].join("\n\n")}\n`,
  );
  log(`Wrote ${chosen.length} answers to ${file}`);
}
