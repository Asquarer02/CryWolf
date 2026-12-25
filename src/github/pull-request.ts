import { posix } from "node:path";
import { getOctokit } from "@actions/github";
import { ConfigError } from "../core/config.ts";

/** The parts of the runner's context that CryWolf reads. `@actions/github` provides it. */
export interface Context {
  eventName: string;
  apiUrl: string;
  repo: { owner: string; repo: string };
  /** For a push, the branch as `refs/heads/main`, and its new commit. */
  ref: string;
  sha: string;
  payload: {
    repository?: { name: string; default_branch?: string };
    /** The finished run that started this one, if one did. */
    workflow_run?: { event: string; head_branch: string; head_sha: string };
    // Partly optional, because GitHub's own type only promises the number.
    pull_request?: {
      number: number;
      /** The repo is null when the fork has been deleted. */
      head?: { sha: string; repo: { full_name: string } | null };
      /** The ref is the branch it will be merged into. */
      base?: { ref: string; repo: { full_name: string } };
    };
  };
}

export interface RepoFiles {
  /** Undefined when the commit has no such file. */
  readFile(path: string, commit: string): Promise<string | undefined>;
}

export interface Repo extends RepoFiles {
  /** Whether the first commit is part of the history of the second. */
  isBefore(commit: string, later: string): Promise<boolean>;
}

export interface PullRequest extends RepoFiles {
  /** Where it branched off, so changes made on main since then don't count. */
  oldCommit: string;
  newCommit: string;
  /** Replaces CryWolf's earlier comment, or adds one if there is none. */
  writeComment(body: string): Promise<void>;
  /** Replaces CryWolf's earlier comment. Does nothing if there is none. */
  updateComment(body: string): Promise<void>;
}

/** Fork pull requests get no secrets, and must never be given any. */
export function isFromFork({ payload }: Context): boolean {
  const { head, base } = payload.pull_request ?? {};
  return !head?.repo || head.repo.full_name !== base?.repo.full_name;
}

export function openRepo(
  { apiUrl, repo }: Pick<Context, "apiUrl" | "repo">,
  token: string,
): Repo {
  const github = getOctokit(token, { baseUrl: apiUrl });
  return {
    async isBefore(commit, later) {
      try {
        const { data } = await github.rest.repos.compareCommitsWithBasehead({
          ...repo,
          basehead: `${later}...${commit}`,
          per_page: 1,
        });
        return data.status === "behind";
      } catch (error) {
        // A force push can remove a commit.
        if ((error as { status?: number }).status === 404) return false;
        throw error;
      }
    },

    async readFile(path, commit) {
      try {
        const { data } = await github.rest.repos.getContent({
          ...repo,
          path: posix.normalize(path),
          ref: commit,
        });
        if (Array.isArray(data) || data.type !== "file") return undefined;
        if (data.encoding !== "base64") {
          throw new ConfigError(`${path} is too large. The limit is 1 MB.`);
        }
        return Buffer.from(data.content, "base64").toString("utf8");
      } catch (error) {
        if ((error as { status?: number }).status === 404) return undefined;
        throw error;
      }
    },
  };
}

/** `commentId` tells CryWolf's comment apart from those of its other setups. */
export async function openPullRequest(
  { apiUrl, repo, payload }: Context,
  { token, commentId }: { token: string; commentId: string },
): Promise<PullRequest> {
  const { number, head, base } = payload.pull_request ?? {};
  if (!number || !head || !base) {
    throw new Error("The event does not describe a pull request.");
  }
  const github = getOctokit(token, { baseUrl: apiUrl });
  const { data: comparison } =
    await github.rest.repos.compareCommitsWithBasehead({
      ...repo,
      // Not base.sha, which GitHub doesn't always bring up to date.
      basehead: `${base.ref}...${head.sha}`,
      per_page: 1,
    });

  const marker = `<!-- crywolf ${encodeURIComponent(commentId)} -->`;

  async function findComment() {
    const comments = await github.paginate(github.rest.issues.listComments, {
      ...repo,
      issue_number: number as number,
      per_page: 100,
    });
    // Anyone can copy the marker into a comment of their own.
    return comments.find(
      (c) => c.user?.type === "Bot" && c.body?.startsWith(marker),
    );
  }

  async function replaceComment(body: string) {
    const existing = await findComment();
    if (existing) {
      await github.rest.issues.updateComment({
        ...repo,
        comment_id: existing.id,
        body: `${marker}\n${body}`,
      });
    }
    return existing !== undefined;
  }

  return {
    oldCommit: comparison.merge_base_commit.sha,
    newCommit: head.sha,
    ...openRepo({ apiUrl, repo }, token),

    async writeComment(body) {
      await explainRefusal(async () => {
        if (await replaceComment(body)) return;
        await github.rest.issues.createComment({
          ...repo,
          issue_number: number,
          body: `${marker}\n${body}`,
        });
      });
    },

    async updateComment(body) {
      await explainRefusal(() => replaceComment(body));
    },
  };
}

async function explainRefusal(write: () => Promise<unknown>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if ((error as { status?: number }).status !== 403) throw error;
    throw new ConfigError(
      `GitHub didn't let CryWolf comment. The workflow needs the permission "pull-requests: write". GitHub said: ${(error as Error).message}`,
    );
  }
}
