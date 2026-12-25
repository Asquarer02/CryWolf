import { join } from "node:path";
import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { context } from "@actions/github";
import { runHistory } from "./history/run-history.ts";

// GitHub downloads the whole repo to run an action, so the website's look is
// there too. This file is built into dist/.
const themeFolder = join(__dirname, "../site/src/theme");

runHistory(
  { runner: core, context, env: process.env, cache },
  themeFolder,
).catch((error) => core.setFailed(error));
