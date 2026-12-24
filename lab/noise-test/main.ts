import { parseArgs } from "node:util";
import { defaultFolder } from "../study-data/prepare.ts";
import { runNoiseTest } from "./noise-test.ts";

const { values } = parseArgs({
  options: { folder: { type: "string", default: defaultFolder } },
});
const { CLOUDFLARE_API_KEY = "", CLOUDFLARE_ACCOUNT_ID = "" } = process.env;

runNoiseTest({
  baseUrl: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
  apiKey: CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_KEY,
  studyData: values.folder,
  outDir: "lab/noise-test",
  cases: 10,
  runs: 10,
  // Under a third of Cloudflare's free 10,000 a day.
  maxNeurons: 3000,
  log: console.log,
}).then(
  (finished) => {
    if (!finished) process.exitCode = 1;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
