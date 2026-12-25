import { version } from "../package.json";
import type { Models, Run } from "./core/answers.ts";
import {
  type ComparisonResult,
  comparePrompts,
  saveAnswers,
  saveIfComplete,
} from "./core/comparison.ts";
import { ConfigError, type Environment, modelAddress } from "./core/config.ts";
import { checkModel } from "./core/model-check.ts";
import { createModelClient, type ModelSettings } from "./core/model-client.ts";
import {
  canReplaceAnswers,
  isOverLimit,
  type PlannedCalls,
  planComparison,
  planSaving,
} from "./core/plan.ts";
import { type AnswerStore, answersKey } from "./core/saved-answers.ts";
import { type Cache, cachedAnswers } from "./github/answer-cache.ts";
import {
  type PromptChange,
  type PromptSetup,
  readChange,
  readSetup,
} from "./github/changed-prompts.ts";
import {
  NO_CHANGES,
  type Outcome,
  renderComment,
  renderError,
  summarise,
} from "./github/comment.ts";
import {
  type ModelOutcome,
  type Replaced,
  renderModelReport,
  summariseModelCheck,
} from "./github/model-report.ts";
import {
  type Context,
  isFromFork,
  openPullRequest,
  openRepo,
} from "./github/pull-request.ts";
import { oneLine } from "./untrusted-text.ts";

/** What the action needs from the GitHub Actions runner. `@actions/core` provides it. */
export interface Runner {
  info(message: string): void;
  notice(message: string): void;
  warning(message: string): void;
  setFailed(message: string): void;
  setSecret(secret: string): void;
  getInput(name: string): string;
  getMultilineInput(name: string): string[];
  /** The page GitHub shows for the run. */
  summary: { addRaw(text: string): unknown; write(): Promise<unknown> };
}

/** The second is a run that someone starts by hand. */
const WEEKLY_EVENTS = ["schedule", "workflow_dispatch"];

/** Runs CryWolf. The check passes unless `runner.setFailed` is called. */
export async function runAction(
  runner: Runner,
  context: Context,
  env: Environment,
  cache: Cache,
): Promise<void> {
  const action: Action = { runner, context, env, cache };
  try {
    runner.info(`CryWolf ${version}`);
    if (context.eventName === "pull_request") await checkPullRequest(action);
    else if (context.eventName === "push") await saveForPullRequests(action);
    else if (WEEKLY_EVENTS.includes(context.eventName)) {
      await checkModels(action);
    } else {
      runner.setFailed(
        `CryWolf only runs on "pull_request", "push", "schedule" and "workflow_dispatch", but "${context.eventName}" started this workflow.`,
      );
    }
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    runner.setFailed(error.message);
  }
}

/** Everything outside CryWolf, apart from the models. */
interface Action {
  runner: Runner;
  context: Context;
  env: Environment;
  cache: Cache;
}

/**
 * Saves the answers of the prompts on the default branch. Every pull request
 * can read those, while a pull request's own are out of reach for the others.
 */
async function saveForPullRequests(action: Action): Promise<void> {
  const { runner, context } = action;
  const branch = context.payload.repository?.default_branch;
  if (context.ref !== `refs/heads/${branch}`) {
    runner.notice(
      `CryWolf only saves answers on ${branch}, so it did nothing for this push. To avoid such runs, limit "push" to that branch.`,
    );
    return;
  }

  const missing: Reusable[] = [];
  for (const each of await prepareReusable(action)) {
    if (await each.store.load()) {
      runner.info(`${each.setup.config.prompt}: answers were already saved`);
      continue;
    }
    holdToLimit(each.setup, planSaving(each.setup));
    missing.push(each);
  }
  for (const each of missing) await makeAnswers(each, runner);
}

/** A prompt on the default branch whose answers can be reused. */
interface Reusable {
  setup: PromptSetup;
  models: Models;
  store: AnswerStore;
}

/** Leaves out the prompts that have reuse turned off. */
async function prepareReusable(action: Action): Promise<Reusable[]> {
  const { runner, context } = action;
  const repo = openRepo(context, runner.getInput("github_token"));
  const setups = await Promise.all(
    configFiles(runner).map((file) => readSetup(repo, context.sha, file)),
  );
  return setups
    .filter(({ config }) => {
      if (config.reuse_answers) return true;
      runner.info(`${config.prompt}: reuse is turned off, so nothing is saved`);
      return false;
    })
    .map((setup) => ({ setup, ...prepare(setup, setup.prompt, action) }));
}

/** Makes and saves the answers of one prompt. Returns whether that worked. */
async function makeAnswers(
  { setup, models, store }: Reusable,
  runner: Runner,
): Promise<boolean> {
  const { prompt } = setup.config;
  runner.info(`${prompt} needs ${describeCalls(planSaving(setup))}`);
  const result = await saveAnswers(setup.prompt, setup, models, store);
  logFailedCalls(runner, result.failedCalls);
  if (result.saved) {
    runner.info(`${prompt}: answers saved for pull requests`);
    return true;
  }
  const failed = result.failedCalls.length;
  const why =
    failed > 0
      ? `because ${failed} model call${failed === 1 ? "" : "s"} failed`
      : "because GitHub's cache didn't take them";
  runner.warning(
    `${prompt}: the answers were not saved, ${why}. Pull requests will make their own.`,
  );
  return false;
}

/**
 * Compares fresh answers of the prompts on the default branch with the saved
 * ones. Nobody changed the prompt, so a real change means that the model did.
 * Then the run fails, because GitHub tells people about failed runs.
 */
async function checkModels(action: Action): Promise<void> {
  const { runner, context } = action;
  const branch = context.payload.repository?.default_branch;
  // GitHub only promises a payload for runs started by hand. A schedule always
  // runs on the default branch.
  if (
    context.eventName !== "schedule" &&
    context.ref !== `refs/heads/${branch}`
  ) {
    runner.notice(
      `CryWolf only checks the model on ${branch}, where the saved answers are, so it did nothing.`,
    );
    return;
  }

  const prepared = await prepareReusable(action);
  if (prepared.length === 0) {
    runner.warning(
      "Reuse is turned off for every prompt, so there are no saved answers to check the model with.",
    );
    return;
  }
  // Loading an entry also keeps GitHub from deleting it.
  const loaded: { each: Reusable; saved: Run[][] | undefined }[] = [];
  for (const each of prepared) {
    loaded.push({ each, saved: await each.store.load() });
  }
  if (runner.getInput("only_keep_answers") === "true") {
    for (const { each, saved } of loaded) {
      runner.info(
        `${each.setup.config.prompt}: ${saved ? "the saved answers are kept" : "no answers are saved"}`,
      );
    }
    return;
  }
  for (const { each } of loaded) {
    holdToLimit(each.setup, planSaving(each.setup));
  }

  const outcomes: ModelOutcome[] = [];
  for (const { each, saved } of loaded) {
    if (!saved) {
      runner.warning(
        `${each.setup.config.prompt}: no saved answers were found, so this run can't tell whether the model has changed. That is normal the first time and after a change to the prompt, cases or settings.`,
      );
    }
    outcomes.push(
      saved
        ? await checkOneModel(each, saved, runner)
        : {
            setup: each.setup,
            check: undefined,
            saved: await makeAnswers(each, runner),
          },
    );
  }
  try {
    runner.summary.addRaw(renderModelReport(outcomes, context.sha));
    await runner.summary.write();
  } catch (error) {
    runner.info(
      `The run's summary could not be written: ${oneLine((error as Error).message)}`,
    );
  }
}

async function checkOneModel(
  each: Reusable,
  saved: Run[][],
  runner: Runner,
): Promise<ModelOutcome> {
  const { setup, models, store } = each;
  const { config } = setup;
  const more = canReplaceAnswers(setup)
    ? ". If the model has changed, it needs as many again to replace the saved answers"
    : "";
  runner.info(
    `${config.prompt} needs ${describeCalls(planSaving(setup))}${more}`,
  );
  const check = await checkModel(setup.prompt, setup, models, saved);
  logFailedCalls(runner, check.failedCalls);
  await saveIfComplete(store.saveWeekly, check.fresh, config);

  const summary = oneLine(summariseModelCheck(config.prompt, check));
  if (check.status === "incomplete") runner.warning(summary);
  if (check.status === "unchanged") runner.info(summary);
  if (check.status === "incomplete" || check.status === "unchanged") {
    return { setup, check };
  }
  // Before replacing anything, so that no later trouble can hide it.
  runner.setFailed(summary);
  return { setup, check, replaced: await replaceAnswers(each, runner) };
}

/**
 * The answers that showed the change aren't kept: they are more extreme than
 * usual, because a change is only noticed when they are.
 */
async function replaceAnswers(
  each: Reusable,
  runner: Runner,
): Promise<Replaced> {
  if (!(await each.store.retire())) {
    runner.warning(
      `${each.setup.config.prompt}: GitHub's cache didn't work, so the old saved answers are still in use. The run's summary says how to delete them.`,
    );
    return "not retired";
  }
  if (!canReplaceAnswers(each.setup)) return "call limit";
  return (await makeAnswers(each, runner)) ? "replaced" : "failed";
}

function configFiles(runner: Runner): string[] {
  const files = runner.getMultilineInput("config");
  if (files.length === 0) {
    throw new ConfigError("The config input is empty. Name a config file.");
  }
  return files;
}

async function checkPullRequest(action: Action): Promise<void> {
  const { runner, context } = action;
  if (isFromFork(context)) {
    runner.notice(
      "This pull request comes from a fork, so CryWolf skipped it. GitHub doesn't share secrets with forks, and no model was called.",
    );
    return;
  }

  const files = configFiles(runner);
  const pullRequest = await openPullRequest(context, {
    token: runner.getInput("github_token"),
    commentId: files.join(),
  });

  let changed: ChangedPrompt[];
  try {
    // Everything is read before the first model call, so a mistake costs nothing.
    const setups = await Promise.all(
      files.map((file) => readChange(pullRequest, file)),
    );
    const withChanges = setups.filter(({ config, oldPrompt, prompt }) => {
      if (oldPrompt !== prompt) return true;
      runner.info(`${config.prompt} has not changed`);
      return false;
    });
    changed = await Promise.all(
      withChanges.map(async (setup) => ({
        setup,
        compare: await prepareComparison(setup, action),
      })),
    );
  } catch (error) {
    if (error instanceof ConfigError) {
      // Log it first, in case the comment can't be updated either.
      runner.info(oneLine(error.message));
      await pullRequest.updateComment(
        renderError(error.message, pullRequest.newCommit),
      );
    }
    throw error;
  }
  if (changed.length === 0) {
    await pullRequest.updateComment(NO_CHANGES);
    return;
  }

  const outcomes: Outcome[] = [];
  for (const { setup, compare } of changed) {
    const result = await compare?.();
    if (result) report(runner, setup.config.prompt, result);
    outcomes.push({ setup, result });
  }
  await pullRequest.writeComment(
    renderComment(outcomes, pullRequest.newCommit),
  );
}

interface ChangedPrompt {
  setup: PromptChange;
  /** Makes the model calls. Missing when there is no old prompt. */
  compare: (() => Promise<ComparisonResult>) | undefined;
}

/** Undefined when there is no old prompt to compare with. */
async function prepareComparison(
  setup: PromptChange,
  action: Action,
): Promise<ChangedPrompt["compare"]> {
  const { config, cases, oldPrompt, prompt: newPrompt } = setup;
  if (oldPrompt === undefined) return undefined;
  const { models, store } = prepare(setup, oldPrompt, action);
  const { calls, oldAnswers } = await planComparison(setup, store);
  holdToLimit(setup, calls);
  const more = oldAnswers.reuse
    ? `. If the saved answers no longer hold, add ${describeCalls(oldAnswers.toReplace)}`
    : "";
  const early =
    calls.fewestToWrite < calls.toWrite
      ? ". It stops early if the result is clear"
      : "";
  action.runner.info(
    `${config.prompt} needs ${describeCalls(calls)}${more}${early}`,
  );
  return () =>
    comparePrompts({ config, cases, oldPrompt, newPrompt }, models, oldAnswers);
}

/** Stops everything before the first call if this could need too many. */
function holdToLimit(
  { file, config }: PromptSetup,
  planned: PlannedCalls,
): void {
  if (!isOverLimit(planned, config)) return;
  throw new ConfigError(
    `${file}: max_calls is ${config.max_calls}, but ${config.prompt} needs ${describeCalls(planned)}. No model was called. Raise max_calls, or use fewer runs or cases.`,
  );
}

/**
 * Finds what a run still needs, so that no call is made without it. `store` is
 * where the answers of `storedPrompt` are kept.
 */
function prepare(
  setup: PromptSetup,
  storedPrompt: string,
  { runner, env, cache }: Action,
): { models: Models; store: AnswerStore } {
  const { file, config, cases } = setup;
  const apiKey = runner.getInput("api_key");
  if (!apiKey) {
    throw new ConfigError(
      "The api_key input is empty. Pass it from a repository secret that exists.",
    );
  }
  runner.setSecret(apiKey);
  const writerUrl = modelAddress(config.model, "model", file, env);
  const grader = prepareGrader(setup, runner, env, {
    baseUrl: writerUrl,
    apiKey,
  });
  const key = answersKey({
    prompt: storedPrompt,
    cases,
    config,
    writerUrl,
    graderUrl: grader?.baseUrl,
  });
  return {
    models: {
      writer: createModelClient({
        baseUrl: writerUrl,
        apiKey,
        model: config.model.name,
      }),
      grader: grader && createModelClient(grader),
    },
    store: cachedAnswers(cache, key, env, (message) =>
      runner.info(oneLine(message)),
    ),
  };
}

function describeCalls({
  toWrite,
  fewestToWrite,
  toGrade,
}: PlannedCalls): string {
  const canStop = fewestToWrite < toWrite;
  const writing = canStop ? `${fewestToWrite} to ${toWrite}` : `${toWrite}`;
  const most = toWrite + toGrade;
  const calls =
    toGrade === 0
      ? `${writing} model calls to write answers`
      : `${canStop ? `${fewestToWrite} to` : "up to"} ${most} model calls: ${writing} to write answers and up to ${toGrade} to grade them`;
  return `${calls}, not counting repeats`;
}

/** Undefined when no case has a question. Then its key isn't needed either. */
function prepareGrader(
  { file, config, cases }: PromptSetup,
  runner: Runner,
  env: Environment,
  model: { baseUrl: string; apiKey: string },
): ModelSettings | undefined {
  if (!config.grader || cases.every((c) => c.questions.length === 0)) {
    return undefined;
  }
  const baseUrl = modelAddress(config.grader, "grader", file, env);
  // Keeps the model's key from being sent to another address.
  const sameProvider =
    new URL(baseUrl).origin === new URL(model.baseUrl).origin;
  const apiKey =
    runner.getInput("grader_api_key") || (sameProvider ? model.apiKey : "");
  if (!apiKey) {
    throw new ConfigError(
      "The grader_api_key input is empty, and the grader is not at the model's provider. Pass its key from a repository secret that exists.",
    );
  }
  runner.setSecret(apiKey);
  return { baseUrl, apiKey, model: config.grader.name };
}

/** Logs a result and sets the check. */
function report(
  runner: Runner,
  prompt: string,
  result: ComparisonResult,
): void {
  logFailedCalls(runner, result.failedCalls);
  const summary = summarise(prompt, result);
  const { check } = result.verdict;
  if (check === "fail") runner.setFailed(summary);
  else if (check === "warn") runner.warning(summary);
  else runner.info(summary);
}

function logFailedCalls(runner: Runner, reasons: string[]): void {
  for (const reason of new Set(reasons)) {
    runner.info(`A model call failed: ${oneLine(reason)}`);
  }
}
