import type { Models } from "../core/answers.ts";
import {
  ConfigError,
  type Environment,
  graderInUse,
  modelAddress,
} from "../core/config.ts";
import { createModelClient, type ModelSettings } from "../core/model-client.ts";
import { isOverLimit, type PlannedCalls } from "../core/plan.ts";
import type { AnswerStore } from "../core/saved-answers.ts";
import { cachedAnswers } from "../github/answer-cache.ts";
import type { PromptSetup } from "../github/changed-prompts.ts";
import { oneLine } from "../untrusted-text.ts";
import type { Action, Runner } from "./runner.ts";

/**
 * Finds what a run still needs, so that no call is made without it. `store` is
 * where the answers of `storedPrompt` are kept.
 */
export function prepare(
  setup: PromptSetup,
  storedPrompt: string,
  { runner, env, cache }: Action,
): { models: Models; store: AnswerStore } {
  const { file, config } = setup;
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
  return {
    models: {
      writer: createModelClient({
        baseUrl: writerUrl,
        apiKey,
        model: config.model.name,
        extraBody: config.model.extra_body,
      }),
      grader: grader && createModelClient(grader),
    },
    store: cachedAnswers(cache, setup, storedPrompt, env, (message) =>
      runner.info(oneLine(message)),
    ),
  };
}

/** Undefined when no grader is used. Then its key isn't needed either. */
function prepareGrader(
  { file, config, cases }: PromptSetup,
  runner: Runner,
  env: Environment,
  model: { baseUrl: string; apiKey: string },
): ModelSettings | undefined {
  const grader = graderInUse(config, cases);
  if (!grader) return undefined;
  const baseUrl = modelAddress(grader, "grader", file, env);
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
  return {
    baseUrl,
    apiKey,
    model: grader.name,
    extraBody: grader.extra_body,
  };
}

/** Stops everything before the first call if this could need too many. */
export function holdToLimit(
  { file, config }: PromptSetup,
  planned: PlannedCalls,
): void {
  if (!isOverLimit(planned, config)) return;
  throw new ConfigError(
    `${file}: max_calls is ${config.max_calls}, but ${config.prompt} needs ${describeCalls(planned)}. No model was called. Raise max_calls, or use fewer runs or cases.`,
  );
}

export function describeCalls({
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
