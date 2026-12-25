import * as cache from "@actions/cache";
import * as core from "@actions/core";
import { context } from "@actions/github";
import { runAction } from "./action/run-action.ts";

runAction(core, context, process.env, cache).catch((error) =>
  core.setFailed(error),
);
