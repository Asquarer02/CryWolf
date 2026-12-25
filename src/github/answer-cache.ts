import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  // The paths are part of what GitHub looks up, so they must not change.
  const folder = join(env.RUNNER_TEMP ?? tmpdir(), "crywolf");
  const path = join(folder, `${name}.json`);
  const marker = `crywolf-changed-${key}`;
  const markerPath = join(folder, `${marker}.txt`);
  const attempt = async <T>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      if (cache.isFeatureAvailable()) return await work();
      log("GitHub's cache is not available here");
    } catch (error) {
      log(`GitHub's cache failed: ${(error as Error).message}`);
    }
    return undefined;
  };

  /**
   * What the names of usable answers start with. A pull request sees its own
   * entries before those of `main`, however old they are. So once the model has
   * changed, the time of the change becomes part of the name, and answers from
   * before it are no longer found.
   */
  let prefix: string | undefined;
  const findPrefix = async () => {
    if (prefix === undefined) {
      const found = await cache.restoreCache([markerPath], marker, [marker]);
      prefix = found ? `${name}${found.slice(marker.length)}-` : `${name}-`;
    }
    return prefix;
  };
  /** An entry can't be replaced, so each gets a name of its own. */
  const write = async (file: string, text: string, entry: string) => {
    await mkdir(folder, { recursive: true });
    await writeFile(file, text);
    return (await cache.saveCache([file], entry)) !== -1;
  };

  return {
    load: () =>
      attempt(async () => {
        const current = await findPrefix();
        // The newest one is found first.
        const found = await cache.restoreCache([path], current, [current]);
        return found
          ? parseSavedAnswers(await readFile(path, "utf8"))
          : undefined;
      }),
    save: async (runs) =>
      (await attempt(async () => {
        const entry = `${await findPrefix()}${Date.now()}`;
        return write(path, JSON.stringify(runs), entry);
      })) ?? false,
    retire: async () =>
      (await attempt(async () => {
        const now = Date.now();
        const worked = await write(markerPath, `${now}`, `${marker}-${now}`);
        if (worked) prefix = `${name}-${now}-`;
        return worked;
      })) ?? false,
    saveWeekly: async (runs) =>
      (await attempt(() =>
        write(
          path,
          JSON.stringify(runs),
          `crywolf-weekly-${key}-${Date.now()}`,
        ),
      )) ?? false,
  };
}
