import { parseArgs } from "node:util";
import { readSettledGrader } from "../grader-test/grader-test.ts";
import { ROUNDS as GRADER_ROUNDS } from "../grader-test/rounds.ts";
import { defaultFolder } from "../study-data/prepare.ts";
import { runExperiment } from "./experiment.ts";
import { printPower } from "./power.ts";
import { ROUNDS } from "./versions.ts";

/** Why these sizes: see README.md. */
const SIZES = {
  rehearsal: { cases: 40, runs: 1 },
  main: { cases: 120, runs: 3 },
};
const COMMANDS = ["rehearsal", "main", "read", "power"] as const;

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      folder: { type: "string", default: defaultFolder },
      // Just under Cloudflare's free 10,000 a day.
      "max-neurons": { type: "string", default: "9000" },
    },
  });
  const [wanted, ...others] = positionals;
  const command = COMMANDS.find((known) => known === wanted);
  const maxNeurons = Number(values["max-neurons"]);
  if (command !== wanted || others.length > 0 || !(maxNeurons > 0)) {
    throw new Error(
      `Usage: npm run experiment -- [${COMMANDS.join(" | ")}] [--folder <folder>] [--max-neurons <number>]`,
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
