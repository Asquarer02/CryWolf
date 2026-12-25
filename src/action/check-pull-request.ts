import { type ComparisonResult, comparePrompts } from "../core/comparison.ts";
import { ConfigError } from "../core/config.ts";
import { planComparison } from "../core/plan.ts";
import { type PromptChange, readChange } from "../github/changed-prompts.ts";
import {
  NO_CHANGES,
  type Outcome,
  renderComment,
  renderError,
  summarise,
} from "../github/comment.ts";
import { isFromFork, openPullRequest } from "../github/pull-request.ts";
import { oneLine } from "../untrusted-text.ts";
import { describeCalls, holdToLimit, prepare } from "./prepare.ts";
import {
  type Action,
  configFiles,
  logFailedCalls,
  type Runner,
} from "./runner.ts";

/** Compares the prompts that a pull request changed, and comments. */
export async function checkPullRequest(action: Action): Promise<void> {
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
