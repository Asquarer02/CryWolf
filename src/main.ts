import * as core from "@actions/core";
import { runAction } from "./action";

runAction(core).catch((error) => core.setFailed(error));
