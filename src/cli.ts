#!/usr/bin/env node
import {
  USAGE as GRADER_USAGE,
  reportOnGrader,
} from "./commands/grader-report.ts";
import {
  judgePromptfoo,
  USAGE as PROMPTFOO_USAGE,
} from "./commands/promptfoo-verdict.ts";

const [command, ...args] = process.argv.slice(2);

async function run(): Promise<void> {
  switch (command) {
    case "grader-report":
      return reportOnGrader(args, process.env, console.log);
    case "promptfoo":
      // Fails a CI step in the same cases as the action.
      if ((await judgePromptfoo(args, console.log)) === "fail") {
        process.exitCode = 1;
      }
      return;
    default:
      throw new Error(`Usage: ${GRADER_USAGE}\n       ${PROMPTFOO_USAGE}`);
  }
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
