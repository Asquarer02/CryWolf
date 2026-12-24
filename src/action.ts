import { version } from "../package.json";

/** What the action needs from the GitHub Actions runner. `@actions/core` provides it. */
export interface Runner {
  info(message: string): void;
  setFailed(message: string): void;
}

/** Runs CryWolf. The check passes unless `runner.setFailed` is called. */
export async function runAction(runner: Runner): Promise<void> {
  runner.info(`CryWolf ${version}`);
}
