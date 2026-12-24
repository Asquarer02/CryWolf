#!/usr/bin/env node
import { reportOnGrader, USAGE } from "./grader-report.ts";

const [command, ...args] = process.argv.slice(2);

async function run(): Promise<void> {
  if (command !== "grader-report") {
    throw new Error(`Usage: ${USAGE}`);
  }
  await reportOnGrader(args, process.env, console.log);
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
