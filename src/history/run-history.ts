import { type Action, configFiles } from "../action/runner.ts";
import { ConfigError } from "../core/config.ts";
import { addScore, NO_HISTORY, parseHistory } from "../core/history.ts";
import { cachedAnswers } from "../github/answer-cache.ts";
import { readSetup } from "../github/changed-prompts.ts";
import { openHistoryBranch } from "../github/history-branch.ts";
import { type Context, openRepo } from "../github/pull-request.ts";
import { oneLine } from "../untrusted-text.ts";
import { renderHistoryPage } from "./page.ts";

const BRANCH = "crywolf-history";
const DATA = "history.json";
const PAGE = "crywolf-history.html";

/**
 * Adds the scores of the answers that the main workflow saved, and draws the
 * page again. It makes no model calls. `themeFolder` holds the website's look.
 */
export async function runHistory(
  action: Action,
  themeFolder: string,
): Promise<void> {
  try {
    await updateHistory(action, themeFolder);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    action.runner.setFailed(error.message);
  }
}

async function updateHistory(
  { runner, context, env, cache }: Action,
  themeFolder: string,
): Promise<void> {
  const commit = commitOnMain(context);
  if (!commit) {
    runner.notice(
      "The score history only follows the default branch, so it did nothing for this run.",
    );
    return;
  }
  const token = runner.getInput("github_token");
  const repo = openRepo(context, token);
  const setups = await Promise.all(
    configFiles(runner).map((file) => readSetup(repo, commit, file)),
  );

  const branch = await openHistoryBranch(context, token, BRANCH);
  const saved = await branch.read(DATA);
  const history =
    saved === undefined
      ? NO_HISTORY
      : parseHistory(saved, `${DATA} on the branch ${BRANCH}`);

  const prompts = { ...history.prompts };
  let added = 0;
  for (const setup of setups) {
    const { file, config } = setup;
    const newest = prompts[file]?.scores.at(-1);
    if (newest && (await repo.isBefore(commit, newest.commit))) {
      runner.info(
        `${config.prompt}: there is already a score of a newer commit`,
      );
      continue;
    }
    const answers = await cachedAnswers(
      cache,
      setup,
      setup.prompt,
      env,
      (message) => runner.info(oneLine(message)),
    ).newest();
    if (!answers) {
      runner.notice(
        config.reuse_answers
          ? `${config.prompt}: no answers are saved, so there is no score to add. The CryWolf workflow saves them when it runs on a push to the default branch.`
          : `${config.prompt}: reuse_answers is false, so no answers are saved and there is no score to add.`,
      );
      continue;
    }
    const updated = addScore(
      prompts[file],
      { ...setup, ...answers, commit },
      new Date(),
    );
    if (!updated) {
      runner.info(`${config.prompt}: the newest answers are already there`);
      continue;
    }
    prompts[file] = updated;
    added += 1;
  }
  if (added === 0) return;

  const { owner, repo: name } = context.repo;
  const repoUrl = `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${owner}/${name}`;
  const page = await renderHistoryPage(
    setups.flatMap(({ file }) => prompts[file] ?? []),
    repoUrl,
    themeFolder,
  );
  const what = added === 1 ? "a score" : `${added} scores`;
  await branch.write(
    { [DATA]: `${JSON.stringify({ ...history, prompts })}\n`, [PAGE]: page },
    `Add ${what} from ${commit.slice(0, 7)}`,
  );
  runner.notice(
    `Added ${what}. Download the page and open it: ${repoUrl}/blob/${BRANCH}/${PAGE}`,
  );
}

/** The commit whose answers to look for. Undefined if it isn't on main. */
function commitOnMain({ payload, ref, sha }: Context): string | undefined {
  const main = payload.repository?.default_branch;
  if (ref !== `refs/heads/${main}`) return undefined;
  const cause = payload.workflow_run;
  if (!cause) return sha;
  // A fork's branch can be called main too, and its files must not be read.
  const isPullRequest = cause.event.startsWith("pull_request");
  if (isPullRequest || cause.head_branch !== main) return undefined;
  return cause.head_sha;
}
