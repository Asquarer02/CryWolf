import { execFileSync } from "node:child_process";

/** Everything that decides what is asked and how it is judged. Results aren't part of it. */
const CODE = ["src", ":(glob)lab/**/*.ts", "package-lock.json"];

/** The commit to run from. Refuses code that no commit holds. */
export function currentCommit(repo: string): string {
  if (
    git(repo, ["status", "--porcelain", "--untracked-files=all"], CODE) !== ""
  ) {
    throw new Error(
      "Commit your code changes first, so that the run can record which code it used.",
    );
  }
  return git(repo, ["rev-parse", "HEAD"]);
}

/** Refuses to go on with other code than the run started with. */
export function refuseOtherCode(repo: string, commit: string): void {
  const changed = changedSince(repo, commit);
  if (changed === undefined) {
    throw new Error(
      `Can't find commit ${commit}, which this run started from. Fetch it first.`,
    );
  }
  if (changed === "") return;
  throw new Error(
    `This run started from commit ${commit}, and the code has changed since:\n${changed}\nContinue in a copy with the old code: git worktree add <folder> ${commit}, then copy the saved results into it.`,
  );
}

/** The files that differ from the commit, or undefined if it can't be found. */
export function changedSince(repo: string, commit: string): string | undefined {
  try {
    return [
      git(repo, ["diff", "--name-only", commit], CODE),
      git(repo, ["ls-files", "--others", "--exclude-standard"], CODE),
    ]
      .filter((files) => files !== "")
      .join("\n");
  } catch {
    return undefined;
  }
}

function git(repo: string, args: string[], paths: string[] = []): string {
  return execFileSync(
    "git",
    ["-C", repo, ...args, ...(paths.length > 0 ? ["--", ...paths] : [])],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}
