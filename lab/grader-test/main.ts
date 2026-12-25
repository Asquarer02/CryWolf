import { parseArgs } from "node:util";
import { defaultFolder } from "../study-data/prepare.ts";
import { runGraderTest } from "./grader-test.ts";
import { ROUNDS } from "./rounds.ts";

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      folder: { type: "string", default: defaultFolder },
      // Just under Cloudflare's free 10,000 a day.
      "max-neurons": { type: "string", default: "9000" },
    },
  });
  const [use, ...others] = positionals;
  const maxNeurons = Number(values["max-neurons"]);
  if (
    (use !== undefined && use !== "wording" && use !== "final") ||
    others.length > 0 ||
    !(maxNeurons > 0)
  ) {
    throw new Error(
      "Usage: npm run grader-test -- [wording | final] [--folder <folder>] [--max-neurons <number>]",
    );
  }
  const { CLOUDFLARE_API_KEY = "", CLOUDFLARE_ACCOUNT_ID = "" } = process.env;
  return runGraderTest({
    use,
    rounds: ROUNDS,
    baseUrl: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
    apiKey: CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_KEY,
    studyData: values.folder,
    outDir: "lab/grader-test",
    maxNeurons,
    fetch,
    log: console.log,
  });
}

main().then(
  (finished) => {
    if (!finished) process.exitCode = 1;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
