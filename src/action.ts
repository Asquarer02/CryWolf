import { version } from "../package.json";
import {
  type ComparisonResult,
  comparePrompts,
  type PlannedCalls,
  planCalls,
} from "./core/comparison.ts";
import { ConfigError, type Environment, modelAddress } from "./core/config.ts";
import { createModelClient, type ModelClient } from "./core/model-client.ts";
import { type PromptSetup, readSetup } from "./github/changed-prompts.ts";
import {
  NO_CHANGES,
  type Outcome,
  renderComment,
  renderError,
  summarise,
} from "./github/comment.ts";
import {
  type Context,
  isFromFork,
  openPullRequest,
} from "./github/pull-request.ts";

/** What the action needs from the GitHub Actions runner. `@actions/core` provides it. */
export interface Runner {
  info(message: string): void;
  notice(message: string): void;
  warning(message: string): void;
  setFailed(message: string): void;
  setSecret(secret: string): void;
  getInput(name: string): string;
  getMultilineInput(name: string): string[];
}

/** Runs CryWolf. The check passes unless `runner.setFailed` is called. */
export async function runAction(
  runner: Runner,
  context: Context,
  env: Environment,
): Promise<void> {
  try {
    await checkPullRequest(runner, context, env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    runner.setFailed(error.message);
  }
}

async function checkPullRequest(
  runner: Runner,
  context: Context,
  env: Environment,
): Promise<void> {
  runner.info(`CryWolf ${version}`);
  if (context.eventName !== "pull_request") {
    runner.setFailed(
      `CryWolf only runs on "pull_request", but "${context.eventName}" started this workflow.`,
    );
    return;
  }
  if (isFromFork(context)) {
    runner.notice(
      "This pull request comes from a fork, so CryWolf skipped it. GitHub doesn't share secrets with forks, and no model was called.",
    );
    return;
  }

  const files = runner.getMultilineInput("config");
  if (files.length === 0) {
    throw new ConfigError("The config input is empty. Name a config file.");
  }
  const pullRequest = await openPullRequest(context, {
    token: runner.getInput("github_token"),
    commentId: files.join(),
  });

  let changed: ChangedPrompt[];
  try {
    // Everything is read before the first model call, so a mistake costs nothing.
    const setups = await Promise.all(
      files.map((file) => readSetup(pullRequest, file)),
    );
    changed = setups
      .filter(({ config, oldPrompt, newPrompt }) => {
        if (oldPrompt !== newPrompt) return true;
        runner.info(`${config.prompt} has not changed`);
        return false;
      })
      .map((setup) => prepare(setup, runner, env));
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
  setup: PromptSetup;
  /** Makes the model calls. Missing when there is no old prompt. */
  compare?: () => Promise<ComparisonResult>;
}

/**
 * Finds what a comparison still needs and holds it to its call limit, so that
 * no call is made if either is wrong.
 */
function prepare(
  setup: PromptSetup,
  runner: Runner,
  env: Environment,
): ChangedPrompt {
  const { file, config, cases, oldPrompt, newPrompt } = setup;
  if (oldPrompt === undefined) return { setup };

  const apiKey = runner.getInput("api_key");
  if (!apiKey) {
    throw new ConfigError(
      "The api_key input is empty. Pass it from a repository secret that exists.",
    );
  }
  runner.setSecret(apiKey);
  const baseUrl = modelAddress(config.model, "model", file, env);
  const writer = createModelClient({
    baseUrl,
    apiKey,
    model: config.model.name,
  });

  const grader = prepareGrader(setup, runner, env, { baseUrl, apiKey });

  const planned = planCalls(setup);
  const needs = `${config.prompt} needs ${describeCalls(planned)}`;
  const limit = config.max_calls ?? Number.POSITIVE_INFINITY;
  if (planned.toWrite + planned.toGrade > limit) {
    throw new ConfigError(
      `${file}: max_calls is ${limit}, but ${needs}. No model was called. Raise max_calls, or use fewer runs or cases.`,
    );
  }
  runner.info(needs);
  return {
    setup,
    compare: () =>
      comparePrompts(
        { config, cases, oldPrompt, newPrompt },
        { writer, grader },
      ),
  };
}

function describeCalls({ toWrite, toGrade }: PlannedCalls): string {
  return toGrade === 0
    ? `${toWrite} model calls to write answers, not counting repeats`
    : `up to ${toWrite + toGrade} model calls: ${toWrite} to write answers and up to ${toGrade} to grade them, not counting repeats`;
}

/** Undefined when no case has a question. Then its key isn't needed either. */
function prepareGrader(
  { file, config, cases }: PromptSetup,
  runner: Runner,
  env: Environment,
  model: { baseUrl: string; apiKey: string },
): ModelClient | undefined {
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
  return createModelClient({ baseUrl, apiKey, model: config.grader.name });
}

/** Logs a result and sets the check. */
function report(
  runner: Runner,
  prompt: string,
  result: ComparisonResult,
): void {
  for (const reason of new Set(result.failedCalls)) {
    runner.info(`A model call failed: ${oneLine(reason)}`);
  }
  const summary = summarise(prompt, result);
  const { check } = result.verdict;
  if (check === "fail") runner.setFailed(summary);
  else if (check === "warn") runner.warning(summary);
  else runner.info(summary);
}

/** Keeps logged text from starting a line with a workflow command. */
function oneLine(text: string): string {
  return text.replaceAll(/\s+/g, " ");
}
