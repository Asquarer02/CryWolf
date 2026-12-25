import type { Models } from "../core/answers.ts";
import { saveAnswers } from "../core/comparison.ts";
import { planSaving } from "../core/plan.ts";
import type { AnswerStore } from "../core/saved-answers.ts";
import { type PromptSetup, readSetup } from "../github/changed-prompts.ts";
import { openRepo } from "../github/pull-request.ts";
import { describeCalls, holdToLimit, prepare } from "./prepare.ts";
import {
  type Action,
  configFiles,
  logFailedCalls,
  type Runner,
} from "./runner.ts";

/**
 * Saves the answers of the prompts on the default branch. Every pull request
 * can read those, while a pull request's own are out of reach for the others.
 */
export async function saveForPullRequests(action: Action): Promise<void> {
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
export interface Reusable {
  setup: PromptSetup;
  models: Models;
  store: AnswerStore;
}

/** Leaves out the prompts that have reuse turned off. */
export async function prepareReusable(action: Action): Promise<Reusable[]> {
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
export async function makeAnswers(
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
