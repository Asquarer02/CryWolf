import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Cache } from "../src/github/answer-cache.ts";

/**
 * A stand-in for GitHub's cache, with its access rules: a run sees what was
 * saved on its own branch or on `main`, and an entry can never be replaced.
 */
export function standInCache() {
  let broken = false;
  const failIfBroken = () => {
    if (broken) throw new Error("The cache service is down");
  };
  /** File contents by branch, then by key. */
  const branches = new Map<string, Map<string, string>>();
  const entries = (branch: string) => {
    const found = branches.get(branch) ?? new Map<string, string>();
    branches.set(branch, found);
    return found;
  };

  /** The names of the entries that were found and read. */
  const reads: string[] = [];

  return {
    reads,
    /** How many entries a branch has saved. */
    countOn: (branch: string) => entries(branch).size,
    /** The contents of a branch's entries whose names start with this. */
    saved: (branch: string, start: string) =>
      [...entries(branch)].flatMap(([key, text]) =>
        key.startsWith(start) ? [text] : [],
      ),
    /** What a branch has saved, by key. Adding to it saves an entry. */
    entriesOn: (branch: string) => entries(branch),
    /** Makes every later use of the cache fail. */
    breakDown: () => {
      broken = true;
    },
    /** Deletes everything, as GitHub does after a week without use. */
    clear: () => branches.clear(),
    /** Cuts every entry short. */
    damage: () => {
      for (const saved of branches.values()) {
        for (const [key, text] of saved) saved.set(key, text.slice(0, -9));
      }
    },
    /** What a run on this branch gets to use. */
    on: (branch: string): Cache => ({
      isFeatureAvailable: () => true,
      async restoreCache([path = ""], key, prefixes = []) {
        failIfBroken();
        // The newest match of the run's own branch comes first.
        const [found, text] =
          [branch, "main"]
            .flatMap((name) => [...entries(name)].reverse())
            .find(([name]) =>
              [key, ...prefixes].some((start) => name.startsWith(start)),
            ) ?? [];
        if (found === undefined || text === undefined) return undefined;
        reads.push(found);
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
        return found;
      },
      async saveCache([path = ""], key) {
        failIfBroken();
        if (entries(branch).has(key)) return -1;
        entries(branch).set(key, await readFile(path, "utf8"));
        return 1;
      },
    }),
  };
}
