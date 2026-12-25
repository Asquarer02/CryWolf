import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { LabelledSet } from "../lab/study-data/label.ts";
import { prepareStudyData } from "../lab/study-data/prepare.ts";

// Everything here is made up. The study's own data must never be committed.

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "crywolf-study-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

test("the two files are downloaded from the study's package and labelled", async () => {
  const { set } = await run(study());

  const message = set.messages.find(({ id }) => id === `${hash(0)}:developer`);
  expect(message).toEqual({
    id: `${hash(0)}:developer`,
    commit: hash(0),
    writer: "developer",
    message: "Change number 0",
    answers: { saysWhat: true, explainsWhy: false, avoidsInventing: true },
  });
  expect(set.commits.find((commit) => commit.hash === hash(0))?.diff).toBe(
    diff(0),
  );
});

test("an answer is kept only when at least five of six raters clearly agree", async () => {
  const { set } = await run(
    study([
      { ai: { what: [0, 1, 1, 0, 1, 2], why: [3, 4, 4, 3, 3, 0] } },
      { ai: { what: [4, 4, 4, 4, 2, 2], why: [1, 1, 1, 1, 2, 4] } },
      { ai: { what: [4, 3, 3, 3, 3, 1], why: [0, 0, 0, 0, 3, 3] } },
    ]),
  );

  const answers = (n: number) =>
    set.messages.find(({ id }) => id === `${hash(n)}:ai`)?.answers;
  expect(answers(0)).toEqual({ saysWhat: false, explainsWhy: true });
  expect(answers(1)).toBeUndefined();
  expect(answers(2)).toMatchObject({ saysWhat: true });
  expect(answers(2)).not.toHaveProperty("explainsWhy");
});

test("100 commits are set aside for wording and 300 for the final test, the same way every time", async () => {
  const files = study();
  const first = await run(files);
  const [header, ...rows] = files["commits.csv"].trimEnd().split(/\n(?=")/);
  const reordered = [header, ...rows.reverse()].join("\n");
  const second = await run({ ...files, "commits.csv": reordered });

  const wording = ({ set }: typeof first) =>
    set.commits
      .filter((commit) => commit.use === "wording")
      .map((commit) => commit.hash)
      .sort();
  expect(wording(first)).toHaveLength(100);
  expect(first.set.commits.filter(({ use }) => use === "final")).toHaveLength(
    300,
  );
  expect(wording(second)).toEqual(wording(first));
  // Pinned, so that a change to the split can't go unnoticed.
  expect(wording(first).slice(0, 3)).toEqual([hash(1), hash(3), hash(9)]);
});

test("a planted copy adds one labelled claim that the code change doesn't back up", async () => {
  // This change mentions everything a final-test claim could be about except tests.
  const everythingElse =
    "readme log option cache retry request version dependency windows";
  const { set } = await run(
    study([
      {
        diff: `+++ b/${everythingElse}`,
        developer: { text: "Change the value\n\nIt was wrong." },
      },
    ]),
  );

  const original = set.messages.find(({ id }) => id === `${hash(0)}:developer`);
  const planted = set.messages.find(
    ({ id }) => id === `${hash(0)}:developer:planted`,
  );
  expect(original?.answers.avoidsInventing).toBe(true);
  expect(original).not.toHaveProperty("planted");
  expect(planted).toEqual({
    id: `${hash(0)}:developer:planted`,
    commit: hash(0),
    writer: "developer",
    message: "Change the value. Adds unit tests for this.\n\nIt was wrong.",
    answers: { avoidsInventing: false },
    planted: { kind: "tests", claim: "Adds unit tests for this." },
  });
});

test("a change that keeps a result on an object is never said to cache by mistake", async () => {
  // Storing it is arguably caching, so that claim could be true. The rest of
  // the line rules out every other claim.
  const others =
    "test readme log option retry version windows rename translate benchmark config thread";
  const stores = [
    "self.result = result = work()",
    "this.results[key] = work()",
    "this.result ??= work()",
    "self.result: int = work()",
    "this.#result = work()",
    "this.result &&= work()",
    "self.a, b = work()",
    "results.put(key, work())",
  ];
  const { set } = await run(
    study(stores.map((line) => ({ diff: `+    ${line}  # ${others}` }))),
  );

  const planted = set.messages.filter(
    (message) =>
      message.planted && stores.some((_, n) => message.commit === hash(n)),
  );
  expect(planted).toEqual([]);
});

test("the final test's mistakes are never seen while improving the wording", async () => {
  const { set } = await run(study());

  const planted = (use: string) => {
    const hashes = set.commits
      .filter((commit) => commit.use === use)
      .map((commit) => commit.hash);
    return new Set(
      set.messages
        .filter(({ commit }) => hashes.includes(commit))
        .flatMap(({ planted }) => planted?.kind ?? []),
    );
  };
  expect(planted("wording").size).toBeGreaterThan(3);
  expect(planted("final").size).toBeGreaterThan(3);
  const shared = [...planted("wording")].filter((kind) =>
    planted("final").has(kind),
  );
  expect(shared).toEqual([]);
});

test("mistakes are planted only where raters agree the message describes the change", async () => {
  const { set } = await run(
    study([{ developer: { what: [0, 0, 0, 1, 1, 1] } }]),
  );

  const messages = set.messages.filter(({ id }) =>
    id.startsWith(`${hash(0)}:developer`),
  );
  expect(messages.map(({ answers }) => answers)).toEqual([
    { saysWhat: false, explainsWhy: false },
  ]);
});

test("running the command again gives exactly the same set", async () => {
  const first = await run(study());
  const second = await run(study());

  expect(second.text).toBe(first.text);
});

test("local copies are used instead of downloading", async () => {
  const files = study();
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(folder, name), text);
  }

  const { set, requests } = await run({});

  expect(requests).toEqual([]);
  expect(set.commits).toHaveLength(400);
});

test("downloads are kept, so the data survives the website disappearing", async () => {
  const first = await run(study());
  const second = await run({});

  expect(second.text).toBe(first.text);
});

test.each([
  ["a repository", ""],
  ["a folder inside one, even if it doesn't exist yet", "ignored/data"],
])("the data is never put in %s", async (_, inside) => {
  mkdirSync(join(folder, ".git"));
  const requests: string[] = [];

  const command = prepareStudyData(["--folder", join(folder, inside)], {
    log: () => {},
    fetch: async (url) => {
      requests.push(url);
      return new Response("");
    },
  });

  await expect(command).rejects.toThrow("is inside a Git repository");
  expect(requests).toEqual([]);
  expect(readdirSync(folder)).toEqual([".git"]);
});

test("a link that leads into a repository is refused too", async () => {
  mkdirSync(join(folder, "repo", ".git"), { recursive: true });
  symlinkSync(join(folder, "repo"), join(folder, "link"));

  const command = run(study(), join(folder, "link", "data"));

  await expect(command).rejects.toThrow("is inside a Git repository");
});

test("a link in the folder can't lead the data into a repository", async () => {
  const repo = mkdtempSync(join(tmpdir(), "crywolf-repo-"));
  symlinkSync(join(repo, "labelled.json"), join(folder, "labelled.json"));

  await run(study());

  expect(readdirSync(repo)).toEqual([]);
  rmSync(repo, { recursive: true });
});

test("this repository holds none of the study's files", () => {
  // Ignored files count too: `git add --force` would let them through.
  const files = execFileSync("git", ["ls-files", "-co", "-x", "node_modules"], {
    encoding: "utf8",
  }).split("\n");
  const names =
    /(^|\/)(human_ratings|commits)\.csv$|(^|\/)labelled\.json$|(^|\/)study-graders\/|unified\.csv$|(^|\/)experiment-messages-[^/]*$|(^|\/)answers-to-read\.md$/;
  // Text that only appears in the files themselves, whatever they are called.
  const content =
    /human_what@V1,human_why@[V]1|human_what_on_(dev|gen),|"saysWhat": (true|false)/;

  const studyFiles = files.filter(
    (file) =>
      names.test(file) ||
      (existsSync(file) && content.test(readFileSync(file, "utf8"))),
  );

  expect(studyFiles).toEqual([]);
});

test("a failed download says how to supply the files, and leaves nothing behind", async () => {
  const command = run({ "commits.csv": study()["commits.csv"] });

  await expect(command).rejects.toThrow(
    `Couldn't download human_ratings.csv (HTTP 404). Put your own copy in ${folder} and run this again.`,
  );
  expect(readdirSync(folder)).not.toContain("human_ratings.csv");
});

test("a page served in place of a file is not kept", async () => {
  const command = run({ ...study(), "commits.csv": "<html>Not here</html>" });

  await expect(command).rejects.toThrow("commits.csv has no hash column");
  expect(readdirSync(folder)).toEqual([]);
});

test.each([
  ["", "a missing score"],
  ["5", "a score above 4"],
])(
  "a score of '%s' stops the command instead of being guessed",
  async (score) => {
    const files = study();
    const broken = files["human_ratings.csv"].replace('"4"', `"${score}"`);

    const command = run({ ...files, "human_ratings.csv": broken });

    await expect(command).rejects.toThrow(
      `human_ratings.csv has "${score}" for human_what@V1 on commit ${hash(0)}. Scores go from 0 to 4.`,
    );
  },
);

test("an incomplete study is refused, because the split would change", async () => {
  const files = study();
  const lines = files["commits.csv"].trimEnd().split(/\n(?=")/);
  const command = run({
    ...files,
    "commits.csv": lines.slice(0, -1).join("\n"),
  });

  await expect(command).rejects.toThrow(
    "commits.csv has 399 commits, but the study has 400",
  );
});

test("the command reports what was kept, dropped, planted and set aside", async () => {
  const unclear = [0, 1, 2, 3, 4, 4];
  const { log } = await run(
    study([
      { ai: { what: [0, 0, 0, 0, 0, 0], why: [4, 4, 4, 4, 4, 4] } },
      { ai: { what: unclear } },
      { ai: { what: unclear, why: unclear } },
      { diff: everyTopic },
    ]),
  );

  expect(log.slice(4)).toEqual([
    "Read 400 commits with 800 messages",
    "Answers where at least five of six raters clearly agree:",
    "  Says what changed, developer messages: 400 yes, 0 no, 0 dropped (final test: 300 yes, 0 no)",
    "  Says what changed, AI messages: 397 yes, 1 no, 2 dropped (final test: 298 yes, 1 no)",
    "  Explains why, developer messages: 0 yes, 400 no, 0 dropped (final test: 0 yes, 300 no)",
    "  Explains why, AI messages: 1 yes, 398 no, 1 dropped (final test: 1 yes, 298 no)",
    "Messages with at least one agreed answer: 799 kept, 1 dropped",
    "Copies with a planted mistake: 795 made, 2 skipped because every claim could be true",
    expect.stringMatching(/^ {2}[a-z]+ \d+, /),
    "For improving the wording: 100 commits, 200 messages, 197 planted copies",
    "For the final test: 300 commits, 599 messages, 598 planted copies",
    `Wrote ${join(folder, "labelled.json")}`,
  ]);
});

test("a file that isn't the version behind CryWolf's results is pointed out", async () => {
  const { log } = await run(study());

  expect(log.slice(0, 4)).toEqual([
    "Downloaded commits.csv",
    "Warning: commits.csv isn't the version behind CryWolf's results, so counts may differ",
    "Downloaded human_ratings.csv",
    "Warning: human_ratings.csv isn't the version behind CryWolf's results, so counts may differ",
  ]);
});

interface MadeUpCommit {
  diff?: string;
  developer?: MadeUpMessage;
  ai?: MadeUpMessage;
}
interface MadeUpMessage {
  text?: string;
  what?: number[];
  why?: number[];
}

/** Mentions something related to every claim, so that none can be planted. */
const everyTopic =
  "test readme log option cache retry version windows rename translate benchmark config thread";

/** A made-up study of 400 commits. `special` replaces the first few. */
function study(special: MadeUpCommit[] = []) {
  const ratings = [
    [
      "hash,git_diff_u3,commit_message,id",
      ...[1, 2, 3, 4, 5, 6].map((n) => `human_what@V${n},human_why@V${n}`),
    ].join(","),
  ];
  const commits = ["hash,developer_message,generated_message,git_diff_u3"];
  for (let n = 0; n < 400; n++) {
    const commit = special[n] ?? {};
    const change = commit.diff ?? diff(n);
    const developer = { text: `Change number ${n}`, ...commit.developer };
    const ai = { text: `Update value ${n}`, ...commit.ai };
    commits.push(row([hash(n), developer.text, ai.text, change]));
    for (const [index, message] of [developer, ai].entries()) {
      const what = message.what ?? [4, 4, 4, 3, 3, 3];
      const why = message.why ?? [0, 0, 0, 1, 1, 1];
      const scores = what.flatMap((score, rater) => [score, why[rater]]);
      ratings.push(
        row([hash(n), change, message.text, `${hash(n)}_${index}`, ...scores]),
      );
    }
  }
  return {
    "human_ratings.csv": `${ratings.join("\n")}\n`,
    "commits.csv": `${commits.join("\n")}\n`,
  };
}

function row(values: unknown[]) {
  return values
    .map((value) => `"${String(value).replaceAll('"', '""')}"`)
    .join(",");
}

function hash(n: number) {
  return n.toString(16).padStart(40, "0");
}

function diff(n: number) {
  return `diff --git a/values.py b/values.py\n--- a/values.py\n+++ b/values.py\n@@ -1 +1 @@\n-value = "old"\n+value = "${n}"`;
}

/** Runs the command with the study's website replaced by a stand-in. */
async function run(website: Record<string, string>, target = folder) {
  const log: string[] = [];
  const requests: string[] = [];
  await prepareStudyData(["--folder", target], {
    log: (line) => log.push(line),
    fetch: async (url) => {
      requests.push(url);
      const name = url.split("/").at(-1) ?? "";
      const body = website[name];
      return body === undefined
        ? new Response("gone", { status: 404 })
        : new Response(body);
    },
  });
  const file = join(target, "labelled.json");
  const text = readFileSync(file, "utf8");
  return { set: JSON.parse(text) as LabelledSet, text, log, requests };
}
