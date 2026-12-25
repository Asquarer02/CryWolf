import { parseArgs } from "node:util";
import { cloudflare, runCommand } from "../run-command.ts";
import { defaultFolder } from "../study-data/prepare.ts";
import { runNoiseTest } from "./noise-test.ts";

const { values } = parseArgs({
  options: { folder: { type: "string", default: defaultFolder } },
});

runCommand(() =>
  runNoiseTest({
    ...cloudflare(),
    studyData: values.folder,
    outDir: "lab/noise-test",
    cases: 10,
    runs: 10,
    // Under a third of Cloudflare's free 10,000 a day.
    maxNeurons: 3000,
    log: console.log,
  }),
);
