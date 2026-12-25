import { createHash } from "node:crypto";
import { gradeAnswer } from "../../src/core/grader.ts";
import {
  createModelClient,
  type ModelAnswer,
  ModelCallError,
  UnusableReplyError,
} from "../../src/core/model-client.ts";
import { runAll } from "../../src/core/run-all.ts";
import { NEURONS_HEADER, neurons } from "../note-parts.ts";
import { namesTheChange } from "./names.ts";
import {
  type Failed,
  keyOf,
  type Place,
  type SavedMessages,
  type SavedRun,
  type Step,
  TRIES,
} from "./saved.ts";

const MAX_TOKENS = 1500;
/** Refusals of one request, such as one that is too long. Others affect them all. */
const REFUSED = [400, 413, 422];
/**
 * With this many failures of one step in a row, on this many different code
 * changes, the provider is the problem. Fewer can be a problem with the changes.
 */
const TOO_MANY_FAILED = { calls: 8, cases: 3 };
/** After this many failures in a row on one code change, others go first. */
const ENOUGH_ON_ONE_CASE = 4;

export interface CollectOptions {
  baseUrl: string;
  apiKey: string;
  /**
   * The most to use in all, counting every earlier start and round. Calls
   * already under way can pass it.
   */
  maxNeurons: number;
  /** 4 by default. */
  callsAtOnce?: number | undefined;
  log: (line: string) => void;
}

/** Identifies how the models are asked, so that two runs can be told apart. */
export async function fingerprintAsking(questions: string[]): Promise<string> {
  const asked: unknown[] = [MAX_TOKENS, writingPrompt("prompt", "change")];
  const recorder = {
    ask: async (prompt: string) => {
      asked.push(prompt);
      throw new ModelCallError("Not sent", { attempts: 0, limits: {} });
    },
  };
  const example = { input: "change", answer: "message", questions };
  await gradeAnswer(recorder, example).catch(() => {});
  return createHash("sha256").update(JSON.stringify(asked)).digest("hex");
}

function writingPrompt(prompt: string, diff: string): string {
  return `${prompt}\n\n${diff}`;
}

/**
 * Makes the calls that are missing, and stops when the provider can't go on.
 *
 * Much of this repeats `collectGradings` in the grader test, which should not
 * change just before its real run. Bring them together once both have run.
 */
export async function collectAnswers(
  saved: SavedRun,
  messages: SavedMessages,
  diffs: Map<string, string>,
  usedBefore: number,
  { baseUrl, apiKey, maxNeurons, callsAtOnce, log }: CollectOptions,
): Promise<void> {
  const { settings } = saved;
  const writer = createModelClient({ baseUrl, apiKey, model: settings.writer });
  const grader = createModelClient({
    baseUrl,
    apiKey,
    model: settings.grader,
    extraBody: settings.graderExtraBody,
  });
  const prompts = new Map(settings.versions.map((v) => [v.id, v.prompt]));

  let used = usedBefore;
  let stopped = false;
  const stop = (reason: string) => {
    if (!stopped) log(`Stopped: ${reason}`);
    stopped = true;
  };
  /** Without the cost of each call, the limit on Neurons can't work. */
  const spend = (call: { limits: Record<string, string> }): number | null => {
    const spent = neurons([call]);
    if (!call.limits[NEURONS_HEADER] || !Number.isFinite(spent)) {
      stop("the provider didn't report the Neurons it used");
      return null;
    }
    used += spent;
    return spent;
  };

  // A comparison must never mix models, not even versions of one.
  const names = saved.modelNames;
  const isSameModel = (step: Step, { model }: ModelAnswer) => {
    if (names[step] === undefined) names[step] = model;
    if (model === names[step]) return true;
    stop(
      `the ${step} model now calls itself ${model}, not ${names[step]}. The answers can't be compared any more`,
    );
    return false;
  };

  // A failure only counts against its answer once another call of the same step
  // gets through. Until then, that model may be failing on everything.
  const held: Record<Step, Omit<Failed, "isCounted">[]> = {
    writing: [],
    grading: [],
  };
  const settle = (step: Step, isCounted: boolean) => {
    for (const failed of held[step]) saved.add({ ...failed, isCounted });
    held[step] = [];
  };
  const triesUsed = (place: Place, step: Step) =>
    saved.triesUsed(place, step) +
    held[step].filter((failed) => keyOf(failed) === keyOf(place)).length;

  /** Says only what kind of failure it was: a reply could quote the study's data. */
  const stopIfBroken = (step: Step, reason: string) => {
    const calls = held[step].length;
    const cases = new Set(held[step].map((failed) => failed.case)).size;
    if (calls >= TOO_MANY_FAILED.calls && cases >= TOO_MANY_FAILED.cases) {
      stop(`${step} failed ${calls} times in a row, last with ${reason}`);
    }
  };
  const isStuckOn = (hash: string) =>
    Object.values(held).some(
      (failures) =>
        failures.filter((failed) => failed.case === hash).length >=
        ENOUGH_ON_ONE_CASE,
    );

  /** Tries one call until its outcome is saved, or there is no point. */
  const attempt = async <T>(
    place: Place,
    step: Step,
    call: () => Promise<T>,
    replyOf: (result: T) => ModelAnswer,
    keep: (result: T, reply: Pick<Failed, "neurons">) => void,
  ): Promise<void> => {
    const failed = (reason: Failed["reason"], cost: number | null) => ({
      type: "failed" as const,
      ...place,
      step,
      reason,
      neurons: cost,
    });
    while (!stopped && triesUsed(place, step) < TRIES) {
      if (used >= maxNeurons) {
        stop(
          `reached the limit of ${maxNeurons} Neurons for the whole experiment`,
        );
        return;
      }
      try {
        const result = await call();
        const reply = replyOf(result);
        const cost = spend(reply);
        if (isSameModel(step, reply)) {
          settle(step, true);
          keep(result, { neurons: cost });
        } else {
          saved.add({ ...failed("other model", cost), isCounted: false });
        }
        return;
      } catch (error) {
        if (!(error instanceof ModelCallError)) throw error;
        if (error instanceof UnusableReplyError) {
          held[step].push(failed("unusable", spend(error)));
          stopIfBroken(step, "an unusable reply");
        } else if (REFUSED.includes(error.status ?? 0)) {
          held[step].push(failed("refused", 0));
          stopIfBroken(step, `HTTP ${error.status}`);
        } else {
          stop(error.message);
          return;
        }
      }
    }
  };

  const complete = async (place: Place) => {
    const diff = diffs.get(place.case) ?? "";
    if (!saved.answer(place).written) {
      await attempt(
        place,
        "writing",
        () =>
          writer.ask(writingPrompt(prompts.get(place.version) ?? "", diff), {
            maxTokens: MAX_TOKENS,
          }),
        (reply) => reply,
        ({ text, model, tokens }, cost) => {
          // First, so that a saved answer always has its message.
          messages.add(place, text);
          saved.add({ type: "written", ...place, model, tokens, ...cost });
        },
      );
    }
    if (!saved.answer(place).written) return;
    const answer = messages.get(place);
    await attempt(
      place,
      "grading",
      () =>
        gradeAnswer(
          grader,
          {
            input: diff,
            answer,
            questions: settings.questions.map(({ text }) => text),
          },
          // One try, so that the cost of every reply is saved.
          { maxTokens: settings.graderMaxTokens ?? MAX_TOKENS, tries: 1 },
        ),
      ({ reply }) => reply,
      ({ answers, reply: { model, tokens } }, cost) =>
        saved.add({
          type: "graded",
          ...place,
          answers,
          namesTheChange: namesTheChange(answer, diff),
          model,
          tokens,
          ...cost,
        }),
    );
  };
  // One code change that always fails must not hide whether the others work.
  const postponed: Place[] = [];
  await runAll(
    saved.placesLeft().map((place) => async () => {
      if (isStuckOn(place.case)) postponed.push(place);
      else await complete(place);
    }),
    callsAtOnce,
  );
  await runAll(
    postponed.map((place) => () => complete(place)),
    callsAtOnce,
  );
  settle("writing", !stopped);
  settle("grading", !stopped);
}
