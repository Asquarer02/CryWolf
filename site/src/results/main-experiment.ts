import note from "../../../lab/experiment/note.md?raw";
import readme from "../../../lab/experiment/README.md?raw";
import { DROP_LIMIT } from "../../../lab/noise-test/spread.ts";
import { longDate } from "./noise-test.ts";
import { find, section, table } from "./notes.ts";

const run = section(note, "## Main run, round");

const [versions = "", cases = "", runs = ""] = find(
  run,
  /(\d+) versions, (\d+) cases, (\d+) runs each/,
);
const [startedAt = ""] = find(run, /Started on ([\d-]+)/);
const [biggestOkDrop = ""] = find(run, /under the (\d+)-point limit/);
const [missing = ""] = find(run, /^(\d+) answers could not be written/m);

/** How the experiment was set up. */
export const setup = {
  date: longDate(startedAt),
  versions: Number(versions),
  cases: Number(cases),
  runs: Number(runs),
  /** Messages written and graded, before leaving out the missing ones. */
  messages: Number(versions) * Number(cases) * Number(runs),
  missing: Number(missing),
  biggestOkDrop: Number(biggestOkDrop),
};

const [read = "", disagreed = ""] = find(
  readme,
  /read (\d+) of the grader's answers .* disagreed with (\d+)/,
);
/** A person's check of the grader's work in this experiment. */
export const answersRead = { read, disagreed };

interface Comparison {
  version: string;
  verdict: string;
  /** What CryWolf does to the pull request's check. */
  check: string;
  /** In points, as are the ends of the 95% range. */
  change: string;
  range: string;
  /** Whether the simple alarms people use today would fail the check. */
  anyDropFails: boolean;
  limitDropFails: boolean;
  calls: string;
}

const LIMIT_DROP = `${DROP_LIMIT}-point drop` as const;

/** Every other version against the original. */
export const comparisons = table(
  section(run, "### Each version against the original"),
  [
    "Version",
    "Change",
    "95% interval",
    "CryWolf",
    "Any drop",
    LIMIT_DROP,
    "Calls",
  ],
).map((row): Comparison => {
  const [verdict = "", check = ""] = row.CryWolf.split(", ");
  return {
    version: row.Version,
    verdict,
    check,
    change: row.Change,
    range: row["95% interval"],
    anyDropFails: row["Any drop"] === "fails",
    limitDropFails: row[LIMIT_DROP] === "fails",
    calls: row.Calls,
  };
});

export const breaks = comparisons.filter(({ version }) =>
  version.includes("break"),
);
export const copies = comparisons.filter(({ version }) =>
  version.startsWith("Identical copy"),
);

export const rewordings = comparisons.filter(({ version }) =>
  version.startsWith("Rewording"),
);

const FAIL_ON_LIMIT = `Fail on a ${DROP_LIMIT}-point drop` as const;

/** How often each check would fail, over many random draws of the answers. */
export const rates = ["### False alarms", "### How often a smaller check"]
  .flatMap((heading) =>
    table(section(run, heading), [
      "Version",
      "Cases",
      "CryWolf fails",
      "CryWolf only warns of a real drop",
      "Fail on any drop",
      FAIL_ON_LIMIT,
    ]),
  )
  .map((row) => ({
    version: row.Version,
    cases: Number(row.Cases),
    fails: row["CryWolf fails"],
    onlyWarns: row["CryWolf only warns of a real drop"],
    anyDrop: row["Fail on any drop"],
    limitDrop: row[FAIL_ON_LIMIT],
  }));

export const stoppingEarly = table(section(run, "### Stopping early"), [
  "Version",
  "Stopping early",
  "Calls stopping early",
]).map((row) => ({
  version: row.Version,
  verdict: row["Stopping early"].split(", ")[0],
  calls: row["Calls stopping early"],
}));

/** The one whose name starts like this. */
export function named<Row extends { version: string }>(
  rows: Row[],
  start: string,
): Row {
  const row = rows.find(({ version }) => version.startsWith(start));
  if (!row) throw new Error(`The note has no version "${start}".`);
  return row;
}
