import type { Run } from "../core/answers.ts";
import { saveIfComplete } from "../core/comparison.ts";
import { checkModel } from "../core/model-check.ts";
import { canReplaceAnswers, planSaving } from "../core/plan.ts";
import {
  type ModelOutcome,
  type Replaced,
  renderModelReport,
  summariseModelCheck,
} from "../github/model-report.ts";
import { oneLine } from "../untrusted-text.ts";
import { describeCalls, holdToLimit } from "./prepare.ts";
import { type Action, logFailedCalls, type Runner } from "./runner.ts";
import { makeAnswers, prepareReusable, type Reusable } from "./save-answers.ts";

/**
 * Compares fresh answers of the prompts on the default branch with the saved
 * ones. Nobody changed the prompt, so a real change means that the model did.
 * Then the run fails, because GitHub tells people about failed runs.
 */
export async function checkModels(action: Action): Promise<void> {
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
