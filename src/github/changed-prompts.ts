import {
  type Config,
  ConfigError,
  parseCases,
  parseConfig,
  type TestCase,
} from "../core/config.ts";
import type { PullRequest, RepoFiles } from "./pull-request.ts";

/** What one config file sets up. */
export interface PromptSetup {
  file: string;
  config: Config;
  cases: TestCase[];
  prompt: string;
}

/** A setup as the pull request leaves it, with the prompt it had before. */
export interface PromptChange extends PromptSetup {
  /** Undefined when none was found, usually because the prompt is new. */
  oldPrompt: string | undefined;
}

export async function readChange(
  pullRequest: PullRequest,
  file: string,
): Promise<PromptChange> {
  const { oldCommit, newCommit } = pullRequest;
  const setup = await readSetup(pullRequest, newCommit, file);
  return {
    ...setup,
    oldPrompt:
      (await promptOfOldConfig(pullRequest, file)) ??
      (await pullRequest.readFile(setup.config.prompt, oldCommit)),
  };
}

export async function readSetup(
  repo: RepoFiles,
  commit: string,
  file: string,
): Promise<PromptSetup> {
  const read = async (path: string, askedBy = "") => {
    const text = await repo.readFile(path, commit);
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
    prompt: await read(config.prompt, "prompt"),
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
