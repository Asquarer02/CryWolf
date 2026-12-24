import { posix } from "node:path";
import {
  type Config,
  ConfigError,
  type Environment,
  parseCases,
  parseConfig,
  type TestCase,
} from "../core/config.ts";
import type { PullRequest } from "./pull-request.ts";

/** What one config file sets up, as the pull request leaves it. */
export interface PromptSetup {
  config: Config;
  cases: TestCase[];
  newPrompt: string;
  /** Undefined when the prompt is new. */
  oldPrompt: string | undefined;
}

export async function readSetup(
  pullRequest: PullRequest,
  file: string,
  env: Environment,
): Promise<PromptSetup> {
  const { oldCommit, newCommit } = pullRequest;
  const read = async (path: string, askedBy = "") => {
    const text = await pullRequest.readFile(posix.normalize(path), newCommit);
    if (text !== undefined) return text;
    throw new ConfigError(
      askedBy
        ? `${file}: ${askedBy} names a file that does not exist: ${path}`
        : `The config file ${path} does not exist`,
    );
  };

  const config = parseConfig(await read(file), file, env);
  return {
    config,
    cases: parseCases(await read(config.cases, "cases"), config.cases),
    newPrompt: await read(config.prompt, "prompt"),
    oldPrompt: await pullRequest.readFile(
      posix.normalize(
        (await oldPromptPath(pullRequest, file, env)) ?? config.prompt,
      ),
      oldCommit,
    ),
  };
}

/** The old config names the old prompt, which may have been in another file. */
async function oldPromptPath(
  { readFile, oldCommit }: PullRequest,
  file: string,
  env: Environment,
): Promise<string | undefined> {
  const oldConfig = await readFile(posix.normalize(file), oldCommit);
  if (oldConfig === undefined) return undefined;
  try {
    return parseConfig(oldConfig, file, env).prompt;
  } catch {
    // It may have been broken, and this pull request may be the fix.
    return undefined;
  }
}
