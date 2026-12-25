import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parse } from "csv-parse/sync";
import { columns, type LabelledSet, labelMessages, type Row } from "./label.ts";
import { describeSet } from "./report.ts";

/** The replication package of Zeng et al., arXiv 2507.10906. */
const website = "https://anonymous.4open.science/api/repo/4k8asu/file/";

/** Outside any repository, so the data can't be committed by mistake. */
export const defaultFolder = join(homedir(), ".cache", "crywolf", "study-data");

/** Reads what `npm run study-data` prepared. */
export function readLabelledSet(folder: string): LabelledSet {
  const file = join(folder, "labelled.json");
  if (!existsSync(file)) {
    throw new Error(`Can't find ${file}. Run \`npm run study-data\` first.`);
  }
  return JSON.parse(readFileSync(file, "utf8"));
}

/** The version of each file that CryWolf's results use. */
const sha256 = {
  "commits.csv":
    "ba43fb4e28b5d90c26e53bdd00e2442113775cea5c5e34958f6d3ba62f6e1270",
  "human_ratings.csv":
    "3bbefd77961bce79fcc2dadea127421f902795f21954411c4182b7e4bd733c9d",
};
type StudyFile = keyof typeof sha256;

/** What the command needs from the outside world. */
export interface Outside {
  fetch(url: string): Promise<Response>;
  log(line: string): void;
}

/**
 * Writes `labelled.json`, the messages for testing the grader, to `--folder`.
 * Uses the study's files in that folder, and downloads any that are missing.
 */
export async function prepareStudyData(
  args: string[],
  outside: Outside,
): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { folder: { type: "string", default: defaultFolder } },
  });
  const folder = resolve(values.folder);
  refuseInsideRepository(folder);
  mkdirSync(folder, { recursive: true });

  const commits = await readStudyFile("commits.csv", folder, outside);
  const ratings = await readStudyFile("human_ratings.csv", folder, outside);
  const set = labelMessages(commits, ratings);
  const output = join(folder, "labelled.json");
  save(output, `${JSON.stringify(set, null, 2)}\n`);
  for (const line of describeSet(set)) outside.log(line);
  outside.log(`Wrote ${output}`);
}

/**
 * The study's data has no stated licence, so it must never be committed.
 * Ignoring the folder isn't enough: `git add --force` or an edited
 * `.gitignore` would let it through.
 */
export function refuseInsideRepository(folder: string): void {
  let existing = folder;
  while (!existsSync(existing)) existing = dirname(existing);
  let parent = realpathSync(existing);
  while (!existsSync(join(parent, ".git"))) {
    if (parent === dirname(parent)) return;
    parent = dirname(parent);
  }
  throw new Error(
    `${folder} is inside a Git repository (${parent}), so the study's data could be committed. Choose another folder with --folder.`,
  );
}

/** Replaces the file, rather than following a link to somewhere else. */
export function save(file: string, content: string | Buffer): void {
  const unfinished = `${file}.${process.pid}.tmp`;
  writeFileSync(unfinished, content, { flag: "wx" });
  renameSync(unfinished, file);
}

/** Reads the copy in the folder, or downloads one and keeps it there. */
async function readStudyFile(
  name: StudyFile,
  folder: string,
  outside: Outside,
): Promise<Row[]> {
  const file = join(folder, name);
  const isLocal = existsSync(file);
  const content = isLocal
    ? readFileSync(file)
    : await download(`datasets/${name}`, name, folder, outside);
  const rows = parseStudyFile(name, content);
  if (!isLocal) save(file, content);
  outside.log(
    isLocal ? `Using the copy of ${name} in ${folder}` : `Downloaded ${name}`,
  );
  if (createHash("sha256").update(content).digest("hex") !== sha256[name]) {
    outside.log(
      `Warning: ${name} isn't the version behind CryWolf's results, so counts may differ`,
    );
  }
  return rows;
}

/**
 * Downloads a file of the study's package. The error says to put a copy called
 * `name` in `folder`.
 */
export async function download(
  path: string,
  name: string,
  folder: string,
  outside: Pick<Outside, "fetch">,
): Promise<Buffer> {
  const address = path.split("/").map(encodeURIComponent).join("/");
  let problem: string;
  try {
    const response = await outside.fetch(website + address);
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    problem = `HTTP ${response.status}`;
  } catch (error) {
    problem = error instanceof Error ? error.message : String(error);
  }
  throw new Error(
    `Couldn't download ${name} (${problem}). Put your own copy in ${folder} and run this again.`,
  );
}

function parseStudyFile(name: StudyFile, content: Buffer): Row[] {
  const [header = [], ...records] = parse(content, { bom: true });
  for (const column of columns[name]) {
    if (!header.includes(column)) {
      throw new Error(`${name} has no ${column} column.`);
    }
  }
  return records.map((record) =>
    Object.fromEntries(header.map((column, n) => [column, record[n] ?? ""])),
  );
}
