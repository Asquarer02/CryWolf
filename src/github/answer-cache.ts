import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Environment } from "../core/config.ts";
import { type AnswerStore, parseSavedAnswers } from "../core/saved-answers.ts";

/** The parts of GitHub's cache that CryWolf uses. `@actions/cache` provides it. */
export interface Cache {
  /** False where there is no cache, such as on some GitHub servers. */
  isFeatureAvailable(): boolean;
  /**
   * Writes the files of the entry with this key, or of the newest one that
   * starts with a prefix. Returns undefined if there is none.
   */
  restoreCache(
    paths: string[],
    key: string,
    prefixes?: string[],
  ): Promise<string | undefined>;
  /** Returns -1 if it didn't work, for example because the entry exists. */
  saveCache(paths: string[], key: string): Promise<number>;
}

/**
 * Keeps answers in GitHub's cache. Pull requests can read what `main` saved,
 * but not what other pull requests saved. The cache only saves calls, so
 * trouble with it is logged and never stops a check.
 */
export function cachedAnswers(
  cache: Cache,
  key: string,
  env: Environment,
  log: (message: string) => void,
): AnswerStore {
  const name = `crywolf-answers-${key}`;
  // The path is part of what GitHub looks up, so it must not change.
  const path = join(env.RUNNER_TEMP ?? tmpdir(), "crywolf", `${name}.json`);
  const attempt = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      if (cache.isFeatureAvailable()) return await work();
      log("GitHub's cache is not available here");
    } catch (error) {
      log(`GitHub's cache failed: ${(error as Error).message}`);
    }
    return undefined;
  };

  return {
    load: () =>
      attempt(async () => {
        const found = await cache.restoreCache([path], name, [name]);
        return found
          ? parseSavedAnswers(await readFile(path, "utf8"))
          : undefined;
      }),
    save: async (runs) =>
      (await attempt(async () => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, JSON.stringify(runs));
        // An entry can't be replaced, so each gets a name of its own. The
        // newest one is found first.
        const entry = `${name}-${Date.now()}`;
        return (await cache.saveCache([path], entry)) !== -1;
      })) ?? false,
  };
}
