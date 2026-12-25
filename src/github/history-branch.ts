import { getOctokit } from "@actions/github";
import { ConfigError } from "../core/config.ts";
import type { Context } from "./pull-request.ts";

/** A branch that holds only CryWolf's own files, apart from the user's code. */
export interface HistoryBranch {
  /** Undefined when the branch or the file doesn't exist. */
  read(path: string): Promise<string | undefined>;
  /** Replaces everything on the branch in one commit. Makes it if needed. */
  write(files: Record<string, string>, message: string): Promise<void>;
}

/**
 * Opens a branch as it is now. If something else is pushed to it before the
 * write, GitHub refuses the write, so no score is lost unnoticed.
 */
export async function openHistoryBranch(
  { apiUrl, repo }: Pick<Context, "apiUrl" | "repo">,
  token: string,
  branch: string,
): Promise<HistoryBranch> {
  const { git, repos } = getOctokit(token, { baseUrl: apiUrl }).rest;
  const tip = await unlessMissing(async () => {
    const { data } = await git.getRef({ ...repo, ref: `heads/${branch}` });
    return data.object.sha;
  });

  return {
    async read(path) {
      if (!tip) return undefined;
      return unlessMissing(async () => {
        const { data } = await repos.getContent({
          ...repo,
          path,
          ref: tip,
          // The usual form leaves out the content of files over 1 MB.
          mediaType: { format: "raw" },
        });
        return data as unknown as string;
      });
    },

    async write(files, message) {
      try {
        const { data: tree } = await git.createTree({
          ...repo,
          tree: Object.entries(files).map(([path, content]) => ({
            path,
            content,
            mode: "100644",
            type: "blob",
          })),
        });
        const { data: commit } = await git.createCommit({
          ...repo,
          message,
          tree: tree.sha,
          parents: tip ? [tip] : [],
        });
        const { sha } = commit;
        if (tip) await git.updateRef({ ...repo, ref: `heads/${branch}`, sha });
        else await git.createRef({ ...repo, ref: `refs/heads/${branch}`, sha });
      } catch (error) {
        if ((error as { status?: number }).status !== 403) throw error;
        throw new ConfigError(
          `GitHub didn't let CryWolf save the history. This workflow needs the permission "contents: write". GitHub said: ${(error as Error).message}`,
        );
      }
    },
  };
}

async function unlessMissing<T>(
  request: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await request();
  } catch (error) {
    if ((error as { status?: number }).status === 404) return undefined;
    throw error;
  }
}
