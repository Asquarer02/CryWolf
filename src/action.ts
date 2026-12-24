import { version } from "../package.json";
import { type CheckResult, checkPrompt } from "./core/check.ts";
import { ConfigError, type Environment } from "./core/config.ts";
import { createModelClient } from "./core/model-client.ts";
import { readSetup } from "./github/changed-prompts.ts";
import {
  NO_CHANGES,
  type Outcome,
  renderComment,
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
  const pullRequest = await openPullRequest(context, {
    token: runner.getInput("github_token"),
    commentId: files.join(),
  });
  // Every file is read before the first model call, so a mistake costs nothing.
  const setups = await Promise.all(
    files.map((file) => readSetup(pullRequest, file, env)),
  );
  const changed = setups.filter((setup) => {
    if (setup.oldPrompt !== setup.newPrompt) return true;
    runner.info(`${setup.config.prompt} has not changed`);
    return false;
  });
  if (changed.length === 0) {
    await pullRequest.updateComment(NO_CHANGES);
    return;
  }

  const apiKey = runner.getInput("api_key");
  if (apiKey) runner.setSecret(apiKey);
  else if (changed.some(({ oldPrompt }) => oldPrompt !== undefined)) {
    throw new ConfigError(
      "The api_key input is empty. Pass it from a repository secret that exists.",
    );
  }

  const outcomes: Outcome[] = [];
  for (const setup of changed) {
    const { config, cases, oldPrompt, newPrompt } = setup;
    if (oldPrompt === undefined) {
      outcomes.push({ setup });
      continue;
    }
    const writer = createModelClient({
      baseUrl: config.model.base_url,
      apiKey,
      model: config.model.name,
    });
    const result = await checkPrompt(
      { config, cases, oldPrompt, newPrompt },
      writer,
    );
    report(runner, config.prompt, result);
    outcomes.push({ setup, result });
  }
  await pullRequest.writeComment(
    renderComment(outcomes, pullRequest.newCommit),
  );
}

/** Logs a result and sets the check. */
function report(runner: Runner, prompt: string, result: CheckResult): void {
  for (const reason of new Set(result.failedCalls)) {
    // On one line, so that it can't start a line with a workflow command.
    runner.info(`A model call failed: ${reason.replaceAll(/\s+/g, " ")}`);
  }
  const summary = summarise(prompt, result);
  const { check } = result.verdict;
  if (check === "fail") runner.setFailed(summary);
  else if (check === "warn") runner.warning(summary);
  else runner.info(summary);
}
