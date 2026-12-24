import { seededRandom } from "../../../lab/seeded-random.ts";
import type { Experiment, Grading } from "./experiment.ts";

const CASES = 60;
const RUNS = 3;

/** How much each made-up version lowers a case's chance of passing. */
const versions: { name: string; harm: number }[] = [
  { name: "Original", harm: 0 },
  { name: "Identical copy", harm: 0 },
  { name: "Rewording 1", harm: 0 },
  { name: "Rewording 2", harm: 0.03 },
  { name: "Small break 1", harm: 0.1 },
  { name: "Small break 2", harm: 0.18 },
  { name: "Obvious break 1", harm: 0.5 },
  { name: "Obvious break 2", harm: 0.7 },
];

const questions = ["Says what changed", "Explains why", "Avoids inventing"];

/** Made-up results in the experiment's shape. They must never be published. */
export function sampleExperiment(): Experiment {
  const random = seededRandom(1);
  const passChances = Array.from({ length: CASES }, () =>
    random() < 0.7 ? 1 : 0.4 + random() / 2,
  );
  return {
    sample: true,
    startedAt: "2026-01-01",
    biggestOkDrop: 10,
    versions: versions.map(({ name, harm }) => ({
      name,
      cases: passChances.map((chance) =>
        Array.from({ length: RUNS }, () => random() < chance - harm),
      ),
    })),
    gradings: questions.flatMap((question) =>
      (["Developer", "AI"] as const).flatMap((writer) =>
        Array.from({ length: 80 }, (): Grading => {
          const people = random() < 0.6;
          const right = random() < 0.93;
          return { question, writer, people, grader: right ? people : !people };
        }),
      ),
    ),
  };
}
