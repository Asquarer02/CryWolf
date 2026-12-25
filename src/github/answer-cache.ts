import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Run } from "../core/answers.ts";
import { type Environment, graderInUse, modelAddress } from "../core/config.ts";
import {
  type AnswerStore,
  answersKey,
  parseSavedAnswers,
} from "../core/saved-answers.ts";
import type { PromptSetup } from "./changed-prompts.ts";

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

export interface DatedAnswers {
  runs: Run[][];
  savedAt: Date;
}

export interface CachedAnswers extends AnswerStore {
  /**
   * The newest full set, with the time it was saved. It can be one of a weekly
   * run, which `load` never gives.
   */
  newest(): Promise<DatedAnswers | undefined>;
}

/**
 * Keeps answers in GitHub's cache. Pull requests can read what `main` saved,
 * but not what other pull requests saved. The cache only saves calls, so
 * trouble with it is logged and never stops a check. `prompt` is the one that
 * wrote the answers, which need not be the one in the setup.
 */
export function cachedAnswers(
  cache: Cache,
  { file, cases, config }: PromptSetup,
  prompt: string,
  env: Environment,
  log: (message: string) => void,
): CachedAnswers {
  const grader = graderInUse(config, cases);
  const key = answersKey({
    prompt,
    cases,
    config,
    writerUrl: modelAddress(config.model, "model", file, env),
    graderUrl: grader && modelAddress(grader, "grader", file, env),
  });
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

  /** The newest usable entry whose name starts like this. */
  const find = async (start: string): Promise<DatedAnswers | undefined> => {
    const found = await cache.restoreCache([path], start, [start]);
    if (!found) return undefined;
    const runs = parseSavedAnswers(await readFile(path, "utf8"));
    // Every name ends with the time.
    const savedAt = new Date(Number(found.split("-").at(-1)));
    return runs && { runs, savedAt };
  };
  const findReusable = () => attempt(async () => find(await findPrefix()));

  return {
    load: async () => (await findReusable())?.runs,
    newest: async () => {
      // One after the other, because both are restored to the same path.
      const reusable = await findReusable();
      const weekly = await attempt(() => find(`crywolf-weekly-${key}-`));
      if (!reusable || !weekly) return reusable ?? weekly;
      return weekly.savedAt > reusable.savedAt ? weekly : reusable;
    },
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
