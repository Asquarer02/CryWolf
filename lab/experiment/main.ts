import { parseArgs } from "node:util";
import { readSettledGrader } from "../grader-test/grader-test.ts";
import { ROUNDS as GRADER_ROUNDS } from "../grader-test/rounds.ts";
import { defaultFolder } from "../study-data/prepare.ts";
import { runExperiment } from "./experiment.ts";
import { printPower } from "./power.ts";
import { ROUNDS, SIZES } from "./versions.ts";

const COMMANDS = ["rehearsal", "main", "read", "power"] as const;

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      folder: { type: "string", default: defaultFolder },
      // About 1.75 times the estimate. At most $2.53, at $0.011 per 1,000.
      "max-neurons": { type: "string", default: "230000" },
      "calls-at-once": { type: "string", default: "4" },
    },
  });
  const [wanted, ...others] = positionals;
  const command = COMMANDS.find((known) => known === wanted);
  const maxNeurons = Number(values["max-neurons"]);
  const callsAtOnce = Number(values["calls-at-once"]);
  if (
    command !== wanted ||
    others.length > 0 ||
    !(maxNeurons > 0) ||
    !(Number.isInteger(callsAtOnce) && callsAtOnce > 0)
  ) {
    throw new Error(
      `Usage: npm run experiment -- [${COMMANDS.join(" | ")}] [--folder <folder>] [--max-neurons <number>] [--calls-at-once <number>]`,
    );
  }
  if (command === "power") {
    printPower({ trials: 200, sizes: [60, 120], log: console.log });
    return true;
  }
  const { CLOUDFLARE_API_KEY = "", CLOUDFLARE_ACCOUNT_ID = "" } = process.env;
  return runExperiment({
    command,
    rounds: ROUNDS,
    sizes: SIZES,
    readGrader: () =>
      readSettledGrader({
        rounds: GRADER_ROUNDS,
        studyData: values.folder,
        outDir: "lab/grader-test",
      }),
    baseUrl: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
    apiKey: CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_KEY,
    repo: ".",
    studyData: values.folder,
    outDir: "lab/experiment",
    maxNeurons,
    callsAtOnce,
    resamples: 500,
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
