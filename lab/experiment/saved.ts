import { join } from "node:path";
import type { ModelAnswer } from "../../src/core/model-client.ts";
import { JsonLines } from "./json-lines.ts";
import type { PromptVersion } from "./versions.ts";

/** "rehearsal" tries the prompts on other commits before the "main" run. */
export type Stage = "rehearsal" | "main";

/** Fixed when a run starts. Everything it depends on is here or in the code. */
export interface Settings {
  stage: Stage;
  /** The commit of this repository that the run uses from start to end. */
  commit: string;
  startedAt: string;
  writer: string;
  grader: string;
  /** Sent with every request to the grader, as in the grader test. */
  graderExtraBody?: Record<string, unknown>;
  /** Room for one of the grader's replies, thinking included. 1,500 when missing. */
  graderMaxTokens?: number;
  /** Set when the grader missed its bar and the project's owner accepted that. */
  graderAccepted?: string;
  /** All that were asked in the grader test, because it was only tested that way. */
  questions: { text: string; isCounted: boolean }[];
  /** What the code checks in each message, besides the grader. */
  nameCheck: string;
  versions: PromptVersion[];
  runs: number;
  /** The commits' hashes. Their code changes are never saved, because of their licence. */
  cases: string[];
  /** Identifies the code changes, so that a resumed run can't use others. */
  inputs: string;
  /** Identifies the grader's instructions and how the prompts are sent. */
  asking: string;
  /** The names the models returned in earlier tests, as far as there were any. */
  names: ModelNames;
}

export type ModelNames = Partial<Record<Step, string | null>>;

/** Which answer something is about. */
export interface Place {
  version: string;
  run: number;
  case: string;
}

interface Reply {
  model: string | null;
  tokens: ModelAnswer["tokens"];
  /** Null when the provider didn't report it. */
  neurons: number | null;
}

export interface Written extends Place, Reply {
  type: "written";
}

export interface Graded extends Place, Reply {
  type: "graded";
  /** One for each question, in order. True means yes. */
  answers: boolean[];
  /** What the code found, by `namesTheChange`. It decides nothing. */
  namesTheChange: boolean;
}

/** A try that gave nothing. It never makes an answer fail. */
export interface Failed extends Place {
  type: "failed";
  step: Step;
  /** Never the reply itself, which could quote the study's data. */
  reason: "unusable" | "refused" | "other model";
  /** False when the provider was in trouble, so that it doesn't use up a try. */
  isCounted: boolean;
  neurons: number | null;
}

export type Step = "writing" | "grading";
export type Outcome = Written | Graded | Failed;

/** How often one call is tried, at most, when it gives nothing usable. */
export const TRIES = 3;

/** One answer, with as much as there is of it. */
export interface Answer extends Place {
  written?: Written;
  graded?: Graded;
}

/** One round's saved runs, as far as there are any. */
export interface TestedRound {
  number: number;
  change: string;
  rehearsal: SavedRun | undefined;
  main: SavedRun | undefined;
}

/** A question as the note shows it. */
export function describeQuestion({
  text,
  isCounted,
}: Settings["questions"][number]): string {
  return isCounted ? text : `${text} (not counted)`;
}

/**
 * One run's results, without the messages. Each outcome is added to the end of its file at once, so
 * stopping at any moment loses at most the calls under way.
 */
export class SavedRun {
  readonly settings: Settings;
  readonly outcomes: Outcome[] = [];
  readonly #file: JsonLines;
  readonly #answers = new Map<string, Answer>();
  readonly #tries = new Map<string, number>();

  private constructor(
    file: JsonLines,
    settings: Settings,
    outcomes: Outcome[],
  ) {
    this.#file = file;
    this.settings = settings;
    for (const outcome of outcomes) this.#take(outcome);
  }

  static start(outDir: string, round: number, settings: Settings): SavedRun {
    const file = new JsonLines(join(outDir, fileName(settings.stage, round)));
    // Finds half a first line, which a crash can leave, so that it is replaced.
    file.read();
    file.add(settings);
    return new SavedRun(file, settings, []);
  }

  static read(
    outDir: string,
    stage: Stage,
    round: number,
  ): SavedRun | undefined {
    const file = new JsonLines(join(outDir, fileName(stage, round)));
    const [settings, ...outcomes] = file.read();
    return settings === undefined
      ? undefined
      : new SavedRun(file, settings as Settings, outcomes as Outcome[]);
  }

  add(outcome: Outcome): void {
    this.#file.add(outcome);
    this.#take(outcome);
  }

  answer(place: Place): Answer {
    return this.#answers.get(keyOf(place)) ?? place;
  }

  /** Only the grader decides. What the code found is saved to be shown beside it. */
  isPass({ answers }: Graded): boolean {
    return this.settings.questions.every(
      ({ isCounted }, q) => !isCounted || answers[q],
    );
  }

  triesUsed(place: Place, step: Step): number {
    return this.#tries.get(`${step} ${keyOf(place)}`) ?? 0;
  }

  /** Every answer there should be. Takes turns, so that a slow change in the model hits all versions alike. */
  places(): Place[] {
    const { runs, cases, versions } = this.settings;
    return Array.from({ length: runs }, (_, n) =>
      cases.flatMap((hash) =>
        versions.map(({ id }) => ({ version: id, run: n + 1, case: hash })),
      ),
    ).flat();
  }

  /** What still has a call to make, leaving out what ran out of tries. */
  placesLeft(): Place[] {
    return this.places().filter((place) => {
      const { written, graded } = this.answer(place);
      if (graded) return false;
      return this.triesUsed(place, written ? "grading" : "writing") < TRIES;
    });
  }

  get isFinished(): boolean {
    return this.placesLeft().length === 0;
  }

  /** Includes the tries that failed. */
  get neurons(): number {
    return this.outcomes.reduce((sum, { neurons }) => sum + (neurons ?? 0), 0);
  }

  /** For writing and grading. Undefined until there is an answer to divide by. */
  get neuronsPerAnswer(): number | undefined {
    const graded = this.outcomes.filter(({ type }) => type === "graded").length;
    return graded > 0 && this.neurons > 0 ? this.neurons / graded : undefined;
  }

  /** The names that the models return in this run. */
  get modelNames(): ModelNames {
    const names = { ...this.settings.names };
    for (const outcome of this.outcomes) {
      if (outcome.type === "written") names.writing ??= outcome.model;
      if (outcome.type === "graded") names.grading ??= outcome.model;
    }
    return names;
  }

  #take(outcome: Outcome): void {
    const key = keyOf(outcome);
    if (outcome.type === "failed") {
      if (outcome.isCounted) {
        const counted = `${outcome.step} ${key}`;
        this.#tries.set(counted, (this.#tries.get(counted) ?? 0) + 1);
      }
    } else {
      const { version, run, case: hash } = outcome;
      const answer = this.#answers.get(key) ?? { version, run, case: hash };
      if (answer[outcome.type]) {
        throw new Error(
          `${this.#file.path} has two results for ${key}. Were two starts running at once?`,
        );
      }
      this.#answers.set(key, { ...answer, [outcome.type]: outcome });
    }
    this.outcomes.push(outcome);
  }
}

export function fileName(stage: Stage, round: number): string {
  return `${stage}-${round}.jsonl`;
}

export function keyOf({ version, run, case: hash }: Place): string {
  return `${version}, run ${run}, ${hash}`;
}

/**
 * The messages of one run. They stay beside the study data, outside the
 * repository, because a message can repeat the code change it was written for.
 */
export class SavedMessages {
  readonly #file: JsonLines;
  readonly #texts = new Map<string, string>();

  constructor(studyData: string, { stage }: Settings, round: number) {
    this.#file = new JsonLines(
      join(studyData, `experiment-messages-${fileName(stage, round)}`),
    );
    for (const line of this.#file.read()) {
      const { text, ...place } = line as Place & { text: string };
      this.#texts.set(keyOf(place), text);
    }
  }

  add({ version, run, case: hash }: Place, text: string): void {
    const place = { version, run, case: hash };
    this.#file.add({ ...place, text });
    this.#texts.set(keyOf(place), text);
  }

  get(place: Place): string {
    const text = this.#texts.get(keyOf(place));
    if (text === undefined) {
      throw new Error(
        `${this.#file.path} doesn't have the message for ${keyOf(place)}. Copy that file from where the run started.`,
      );
    }
    return text;
  }
}
