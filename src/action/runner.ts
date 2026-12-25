import { ConfigError, type Environment } from "../core/config.ts";
import type { Cache } from "../github/answer-cache.ts";
import type { Context } from "../github/pull-request.ts";
import { oneLine } from "../untrusted-text.ts";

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

/** Everything outside CryWolf, apart from the models. */
export interface Action {
  runner: Runner;
  context: Context;
  env: Environment;
  cache: Cache;
}

export function configFiles(
  runner: Pick<Runner, "getMultilineInput">,
): string[] {
  const files = runner.getMultilineInput("config");
  if (files.length === 0) {
    throw new ConfigError("The config input is empty. Name a config file.");
  }
  return files;
}

export function logFailedCalls(runner: Runner, reasons: string[]): void {
  for (const reason of new Set(reasons)) {
    runner.info(`A model call failed: ${oneLine(reason)}`);
  }
}
