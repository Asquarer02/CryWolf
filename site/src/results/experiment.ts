import { DROP_LIMIT } from "../../../lab/noise-test/spread.ts";
import {
  type CaseResults,
  decideVerdict,
  type Verdict,
} from "../../../src/core/verdict.ts";

/** The main experiment's raw results, as the results page needs them. */
export interface Experiment {
  /** Made-up results, only for designing the page. */
  sample?: true;
  startedAt: string;
  /** In points. */
  biggestOkDrop: number;
  /** The first is the original; every other one is compared with it. */
  versions: PromptVersion[];
  gradings: Grading[];
}

export interface PromptVersion {
  name: string;
  /** For each case, in the same order in every version: did each run pass? */
  cases: boolean[][];
}

/** One yes/no question about one message, answered by people and the grader. */
export interface Grading {
  question: string;
  writer: "Developer" | "AI";
  people: boolean;
  grader: boolean;
}

export interface PromptRow extends Pick<PromptVersion, "name"> {
  result: Verdict;
  /** Whether the simple alarms people use today would fail the check. */
  anyDropFails: boolean;
  limitDropFails: boolean;
}

export function promptRows({
  versions: [original, ...others],
  biggestOkDrop,
}: Experiment): PromptRow[] {
  return others.map(({ name, cases }) => {
    const results = cases.map(
      (runs, n): CaseResults => ({ old: original?.cases[n] ?? [], new: runs }),
    );
    const result = decideVerdict(results, { biggestOkDrop });
    const change = result.numbers?.change ?? 0;
    return {
      name,
      result,
      anyDropFails: change < 0,
      limitDropFails: change <= -DROP_LIMIT,
    };
  });
}

export interface Accuracy extends Pick<Grading, "question" | "writer"> {
  /** How often the grader was right when people said yes, and when they said no. */
  yes: Score;
  no: Score;
}

export interface Score {
  right: number;
  of: number;
}

export function graderAccuracy(gradings: Grading[]): Accuracy[] {
  const groups = Map.groupBy(
    gradings,
    ({ question, writer }) => `${question}\n${writer}`,
  );
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (!first) return [];
    const { question, writer } = first;
    return {
      question,
      writer,
      yes: score(group, true),
      no: score(group, false),
    };
  });
}

function score(group: Grading[], people: boolean): Score {
  const asked = group.filter((grading) => grading.people === people);
  return {
    right: asked.filter(({ grader }) => grader === people).length,
    of: asked.length,
  };
}
