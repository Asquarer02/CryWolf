import {
  type Config,
  ConfigError,
  parseCases,
  parseConfig,
  type TestCase,
} from "../core/config.ts";
import type { PullRequest } from "./pull-request.ts";

/** What one config file sets up, as the pull request leaves it. */
export interface PromptSetup {
  file: string;
  config: Config;
  cases: TestCase[];
  newPrompt: string;
  /** Undefined when none was found, usually because the prompt is new. */
  oldPrompt: string | undefined;
}

export async function readSetup(
  pullRequest: PullRequest,
  file: string,
): Promise<PromptSetup> {
  const { oldCommit, newCommit } = pullRequest;
  const read = async (path: string, askedBy = "") => {
    const text = await pullRequest.readFile(path, newCommit);
    if (text !== undefined) return text;
    throw new ConfigError(
      askedBy
        ? `${file}: ${askedBy} names a file that does not exist: ${path}`
        : `The config file ${path} does not exist`,
    );
  };

  const config = parseConfig(await read(file), file);
  const cases = parseCases(await read(config.cases, "cases"), config.cases);
  const firstWithQuestions = cases.findIndex(
    ({ questions }) => questions.length > 0,
  );
  if (firstWithQuestions >= 0 && !config.grader) {
    throw new ConfigError(
      `${file}: grader is missing, but case ${firstWithQuestions + 1} in ${config.cases} has questions`,
    );
  }
  return {
    file,
    config,
    cases,
    newPrompt: await read(config.prompt, "prompt"),
    oldPrompt:
      (await promptOfOldConfig(pullRequest, file)) ??
      (await pullRequest.readFile(config.prompt, oldCommit)),
  };
}

/** The old config names the old prompt, which may have been in another file. */
async function promptOfOldConfig(
  { readFile, oldCommit }: PullRequest,
  file: string,
): Promise<string | undefined> {
  const oldConfig = await readFile(file, oldCommit);
  if (oldConfig === undefined) return undefined;
  let path: string;
  try {
    path = parseConfig(oldConfig, file).prompt;
  } catch {
    // It may have been broken, and this pull request may be the fix.
    return undefined;
  }
  return readFile(path, oldCommit);
}
