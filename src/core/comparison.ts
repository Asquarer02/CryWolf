import {
  type Answerer,
  createAnswerer,
  type LossCount,
  type Models,
  type Run,
  runResults,
} from "./answers.ts";
import type { Config, TestCase } from "./config.ts";
import { runUntilClear } from "./early-stopping.ts";
import { type OldAnswersPlan, RERUN_CASES } from "./plan.ts";
import { runAll } from "./run-all.ts";
import {
  type AnswerStore,
  hasNewModel,
  passesDiffer,
  type Rerun,
} from "./saved-answers.ts";
import { decideVerdict, type Verdict } from "./verdict.ts";

export interface Comparison {
  oldPrompt: string;
  newPrompt: string;
  cases: TestCase[];
  config: Config;
}

/** A case with its answers from both prompts. An answer that never came leaves no run. */
export interface ComparedCase {
  testCase: TestCase;
  old: Run[];
  new: Run[];
}

type NotReused = Extract<OldAnswersPlan, { reuse: false }>["because"];

/** What became of the saved answers. Only "reused" means they were used. */
export type OldAnswers =
  | { status: NotReused | "new model" }
  /** `rerunCases` counts those that gave an answer that could be judged. */
  | { status: "reused" | "new pass rate"; rerunCases: number };

export interface ComparisonResult {
  verdict: Verdict;
  cases: ComparedCase[];
  /** How often each prompt was run on each case. Fewer if it stopped early. */
  runs: number;
  oldAnswers: OldAnswers;
  /** How many calls were made, not counting retries. */
  calls: number;
  /** Why each call without an answer failed. */
  failedCalls: string[];
}

/**
 * The largest share of either prompt's answers that can be missing before the
 * verdict is Incomplete. docs/statistics.md explains why.
 */
export const MOST_MISSING_SHARE = 0.2;

/**
 * Runs both prompts on every case and decides whether the new one got worse.
 * The plan says whether saved answers of the old prompt are used. If they no
 * longer hold, they are made again, and new ones are saved for the next check.
 */
export async function comparePrompts(
  { oldPrompt, newPrompt, cases, config }: Comparison,
  models: Models,
  plan: OldAnswersPlan = { reuse: false, because: "turned off" },
): Promise<ComparisonResult> {
  const answerer = createAnswerer(config, models);
  const compared: ComparedCase[] = cases.map((testCase) => ({
    testCase,
    old: [],
    new: [],
  }));

  const lost = { old: 0, new: 0 };
  /** Whether either prompt lost too many, out of this many runs of each case. */
  const lostTooMany = (runs: number) =>
    Math.max(lost.old, lost.new) / (cases.length * runs) > MOST_MISSING_SHARE;
  // The final verdict can only be Incomplete then, so more calls are a waste.
  const isHopeless = () => lostTooMany(config.runs);
  type Side = "old" | "new";
  const run = (side: Side, c: ComparedCase) =>
    collect(
      answerer,
      side === "old" ? oldPrompt : newPrompt,
      c.testCase,
      c[side],
      {
        add: () => {
          lost[side] += 1;
        },
        isTooMany: isHopeless,
      },
    );

  let oldAnswers: OldAnswers = plan.reuse
    ? await rerunSome(plan.runs, (n) =>
        answerer.answer(oldPrompt, cases[n] as TestCase, UNCOUNTED),
      )
    : { status: plan.because };
  const addRuns = (times: number, sides: Side[]) =>
    runAll(everyRun(times, compared, (c) => sides.map((side) => run(side, c))));
  let runsDone = 0;
  const { verdict, runs } = await runUntilClear(
    config,
    async (total, looks) => {
      const more = total - runsDone;
      runsDone = total;
      if (plan.reuse && oldAnswers.status === "reused") {
        await addRuns(more, ["new"]);
        const answersNow = compared.flatMap((c) => c.new);
        if (!isHopeless() && hasNewModel(plan.runs.flat(), answersNow)) {
          // A comparison must never mix models.
          oldAnswers = { status: "new model" };
          for (const c of compared) c.old = [];
          await addRuns(total, ["old"]);
        } else {
          compared.forEach((c, n) => {
            // As many as the new prompt has had, to keep the two sides even.
            c.old = plan.runs[n]?.slice(0, total) ?? [];
          });
        }
      } else {
        // Old and new take turns, so provider trouble hits both alike.
        await addRuns(more, ["old", "new"]);
      }

      const old = runResults(compared.map((c) => c.old));
      const now = runResults(compared.map((c) => c.new));
      return decideVerdict(
        compared.map((_, n) => ({ old: old?.[n] ?? [], new: now?.[n] ?? [] })),
        {
          biggestOkDrop: config.biggest_ok_drop,
          incomplete: lostTooMany(total) || !old || !now,
          looks,
        },
      );
    },
  );
  // A check that stopped early has too few runs to save.
  if (oldAnswers.status !== "reused" && "store" in plan) {
    await saveIfComplete(
      plan.store.save,
      compared.map((c) => c.old),
      config,
    );
  }

  const { calls, failedCalls } = answerer;
  return { verdict, cases: compared, runs, oldAnswers, calls, failedCalls };
}

/** For reruns. They are not part of the verdict, so none has to succeed. */
const UNCOUNTED: LossCount = { add: () => {}, isTooMany: () => false };

export interface SaveResult {
  /** False when a call failed, or when the answers couldn't be stored. */
  saved: boolean;
  failedCalls: string[];
}

/** Runs one prompt on every case and saves the answers for later checks. */
export async function saveAnswers(
  prompt: string,
  setup: Pick<Comparison, "cases" | "config">,
  models: Models,
  store: AnswerStore,
): Promise<SaveResult> {
  // One gap is enough to make the set useless.
  const { runs, failedCalls } = await answerCases(prompt, setup, models, 0);
  return {
    saved: await saveIfComplete(store.save, runs, setup.config),
    failedCalls,
  };
}

export interface AnsweredCases {
  /** The runs of each case, in order. An answer that never came leaves none. */
  runs: Run[][];
  /** Whether more answers are missing or ungraded than allowed. */
  isIncomplete: boolean;
  /** How many calls were made, not counting retries. */
  calls: number;
  /** Why each call without an answer failed. */
  failedCalls: string[];
}

/** Runs one prompt on every case, and stops once too large a share is missing. */
export async function answerCases(
  prompt: string,
  { cases, config }: Pick<Comparison, "cases" | "config">,
  models: Models,
  mostMissingShare: number,
): Promise<AnsweredCases> {
  const answerer = createAnswerer(config, models);
  const answered = cases.map((testCase) => ({ testCase, runs: [] as Run[] }));
  const planned = cases.length * config.runs;
  let lost = 0;
  const losses: LossCount = {
    add: () => {
      lost += 1;
    },
    isTooMany: () => lost / planned > mostMissingShare,
  };
  await runAll(
    everyRun(config.runs, answered, ({ testCase, runs }) => [
      collect(answerer, prompt, testCase, runs, losses),
    ]),
  );
  const { calls, failedCalls } = answerer;
  return {
    runs: answered.map(({ runs }) => runs),
    isIncomplete: losses.isTooMany(),
    calls,
    failedCalls,
  };
}

type Task = () => Promise<void>;

/** Goes through all the cases once for each run. */
function everyRun<T>(
  runs: number,
  cases: T[],
  tasks: (each: T) => Task[],
): Task[] {
  return Array.from({ length: runs }, () => cases.flatMap(tasks)).flat();
}

function collect(
  answerer: Answerer,
  prompt: string,
  testCase: TestCase,
  runs: Run[],
  losses: LossCount,
): Task {
  return async () => {
    const run = await answerer.answer(prompt, testCase, losses);
    if (run) runs.push(run);
  };
}

/** Gaps would stay for every later check, so only a full set is saved. */
export async function saveIfComplete(
  save: AnswerStore["save"],
  runs: Run[][],
  config: Config,
): Promise<boolean> {
  const isComplete = runs.every(
    (each) =>
      each.length === config.runs &&
      each.every(({ grade }) => grade !== "failed"),
  );
  return isComplete && save(runs);
}

/** Reruns a few cases to see whether the saved answers still hold. */
async function rerunSome(
  saved: Run[][],
  answerCase: (index: number) => Promise<Run | undefined>,
): Promise<OldAnswers> {
  const reruns: Rerun[] = [];
  await runAll(
    pickAtRandom([...saved.entries()], RERUN_CASES).map(
      ([n, runs]) =>
        async () => {
          const now = await answerCase(n);
          if (now && now.grade !== "failed") reruns.push({ saved: runs, now });
        },
    ),
  );
  // The reruns aren't kept either way. Those that caused an alarm are more
  // extreme than usual, and one extra run would make the two sides uneven.
  if (
    hasNewModel(
      saved.flat(),
      reruns.map(({ now }) => now),
    )
  ) {
    return { status: "new model" };
  }
  return {
    status: passesDiffer(reruns) ? "new pass rate" : "reused",
    rerunCases: reruns.length,
  };
}

/** Random, so that every case gets its turn over several checks. */
function pickAtRandom<T>(items: T[], count: number): T[] {
  return items
    .map((item) => ({ item, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .slice(0, count)
    .map(({ item }) => item);
}
