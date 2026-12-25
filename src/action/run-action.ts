import { version } from "../../package.json";
import { ConfigError, type Environment } from "../core/config.ts";
import type { Cache } from "../github/answer-cache.ts";
import type { Context } from "../github/pull-request.ts";
import { checkModels } from "./check-models.ts";
import { checkPullRequest } from "./check-pull-request.ts";
import type { Action, Runner } from "./runner.ts";
import { saveForPullRequests } from "./save-answers.ts";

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
