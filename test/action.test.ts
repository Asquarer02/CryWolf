import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { runAction } from "../src/action";

test("a run logs the CryWolf version and passes", async () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));

  const check = await runWithStandIns();

  expect(check).toEqual({ log: [`CryWolf ${version}`], failures: [] });
});

/** Runs the whole action with the outside world replaced by stand-ins. */
async function runWithStandIns() {
  const log: string[] = [];
  const failures: string[] = [];
  await runAction({
    info: (message) => log.push(message),
    setFailed: (message) => failures.push(message),
  });
  return { log, failures };
}
