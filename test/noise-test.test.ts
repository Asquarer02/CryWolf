import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runNoiseTest } from "../lab/noise-test/noise-test.ts";
import {
  answer,
  type Received,
  type Reply,
  standInProvider,
} from "./stand-in-provider.ts";

const ALL_YES = "1. Yes\n2. Yes\n3. Yes";
const WHY_NO = "1. Yes\n2. No\n3. Yes";

const isGrading = (call: Received) => call.body.model.includes("gpt-oss");
const promptOf = (call: Received) => call.body.messages[0]?.content ?? "";

/** A folder like the one `npm run study-data` fills, with made-up commits. */
async function studyFolder(commits: number, name = "commit") {
  const folder = await mkdtemp(join(tmpdir(), "noise-study-"));
  const made = Array.from({ length: commits }, (_, n) => ({
    hash: `${name}${n}`,
    diff: `-old line ${n};\n+new line ${n};`,
    use: "wording",
  }));
  await writeFile(
    join(folder, "labelled.json"),
    JSON.stringify({ commits: made, messages: [] }),
  );
  return folder;
}

/** Runs the command against a stand-in provider. `reply` may override any call. */
async function setUp({
  cases = 2,
  runs = 2,
  maxNeurons = 1000,
  reply = () => undefined,
}: {
  cases?: number;
  runs?: number;
  maxNeurons?: number;
  reply?: (call: number, received: Received) => Reply | undefined;
} = {}) {
  let messages = 0;
  const provider = await standInProvider((call, received) => {
    const special = reply(call, received);
    if (special) return special;
    if (isGrading(received)) return answer(ALL_YES);
    messages += 1;
    return answer(`Message ${messages}`);
  });
  const outDir = await mkdtemp(join(tmpdir(), "noise-out-"));
  const studyData = await studyFolder(cases);
  const run = async (
    overrides: { studyData?: string; apiKey?: string } = {},
  ) => {
    const lines: string[] = [];
    const finished = await runNoiseTest({
      baseUrl: provider.baseUrl,
      apiKey: "secret-key-123",
      studyData,
      outDir,
      cases,
      runs,
      maxNeurons,
      log: (line) => lines.push(line),
      ...overrides,
    });
    return {
      finished,
      output: lines.join("\n"),
      results: JSON.parse(await readFile(join(outDir, "results.json"), "utf8")),
      note: await readFile(join(outDir, "note.md"), "utf8"),
    };
  };
  return { run, outDir, received: provider.received };
}

test("writes and grades a fresh answer for every case in every run", async () => {
  const { run, received } = await setUp({ cases: 2, runs: 3 });

  const { finished, results } = await run();

  expect(finished).toBe(true);
  expect(received.filter((call) => !isGrading(call))).toHaveLength(6);
  const graded = received.filter(isGrading).map(promptOf);
  for (let n = 1; n <= 6; n += 1) {
    expect(graded.filter((p) => p.includes(`Message ${n}`))).toHaveLength(1);
  }
  expect(results.answers).toHaveLength(6);
  expect(results.answers[0].grade.answers).toEqual([true, true, true]);
});

test("an interrupted run continues without repeating or losing anything", async () => {
  const { run, received } = await setUp({
    cases: 2,
    runs: 3,
    // The sixth call grades the third message.
    reply: (call) =>
      call === 6
        ? { status: 400, body: { error: { message: "Daily quota used" } } }
        : undefined,
  });

  const first = await run();
  expect(first.finished).toBe(false);
  expect(first.output).toContain("Daily quota used");
  expect(first.note).toContain("Not finished");
  expect(first.note).not.toContain("## Verdict");
  expect(received).toHaveLength(6);

  const second = await run();
  expect(second.finished).toBe(true);
  // Six messages and six gradings, plus the one that failed.
  expect(received).toHaveLength(13);
  expect(second.results.answers.slice(0, 2)).toEqual(
    first.results.answers.slice(0, 2),
  );
  const texts = second.results.answers.map(
    (saved: { message: { text: string } }) => saved.message.text,
  );
  expect(texts).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Message ${n}`));
});

test.each([
  ["a missing answer", "1. Yes\n3. Yes"],
  ["two answers to one question", "1. Yes\n1. No\n2. Yes\n3. Yes"],
  ["no yes or no", "1. Yes\n2. Partly\n3. Yes"],
])("a grader reply with %s is a failed call, not a fail", async (_, text) => {
  const { run } = await setUp({
    reply: (call) => (call === 2 ? answer(text) : undefined),
  });

  const first = await run();
  expect(first.finished).toBe(false);
  expect(first.output).toContain("unreadable");
  expect(first.results.answers[0]).not.toHaveProperty("grade");

  expect((await run()).finished).toBe(true);
});

test("one no is enough to fail an answer", async () => {
  const { run } = await setUp({
    reply: (_, received) =>
      isGrading(received) ? answer("1) **Yes**\n2) no\n3) Yes.") : undefined,
  });

  const { results } = await run();

  expect(results.answers[0].grade).toMatchObject({
    answers: [true, false, true],
    passed: false,
  });
});

test("stops before the quota it may use is spent, counting earlier starts", async () => {
  const { run, received } = await setUp({
    cases: 2,
    runs: 2,
    maxNeurons: 10,
    reply: (_, call) => ({
      ...answer(isGrading(call) ? ALL_YES : "Fix it"),
      headers: { "cf-ai-neurons": isGrading(call) ? "5" : "0.5" },
    }),
  });

  const first = await run();
  expect(first.finished).toBe(false);
  expect(first.output).toContain("limit of 10 Neurons");
  // Two answers cost 11.
  expect(received).toHaveLength(4);

  await run();
  expect(received).toHaveLength(4);
});

test("a finished test rebuilds its note without calls, a key or the study's data", async () => {
  const { run, received } = await setUp();
  const first = await run();
  const calls = received.length;

  const second = await run({ studyData: "/nowhere", apiKey: "" });

  expect(second.finished).toBe(true);
  expect(second.note).toBe(first.note);
  expect(received).toHaveLength(calls);
});

test("missing study data gives the command that prepares it", async () => {
  const { run } = await setUp();

  await expect(run({ studyData: "/nowhere" })).rejects.toThrow(
    "npm run study-data",
  );
});

test("results made with other settings are not mixed in", async () => {
  const { run, received, outDir } = await setUp({
    reply: (call) => (call === 2 ? answer("?") : undefined),
  });
  await run();
  const file = join(outDir, "results.json");
  const saved = await readFile(file, "utf8");
  await writeFile(file, saved.replace("Say what changed", "Say who changed"));

  await expect(run()).rejects.toThrow("other settings or other study data");
  expect(received).toHaveLength(2);
});

test("records which commit a case came from, but not its code change", async () => {
  const { run } = await setUp();

  const { results, note } = await run();

  expect(results.settings.cases).toContain("commit0");
  expect(JSON.stringify(results) + note).not.toContain("new line");
});

/** Answers fail for `why` in the listed runs. The key is the case's position. */
function failing(cases: number, failingRuns: Record<number, number[]>) {
  let gradings = 0;
  return (_: number, received: Received) => {
    if (!isGrading(received)) return undefined;
    const run = Math.floor(gradings / cases) + 1;
    const position = gradings % cases;
    gradings += 1;
    return answer(failingRuns[position]?.includes(run) ? WHY_NO : ALL_YES);
  };
}

// The percentages below were counted by hand. With one case passing p of the
// runs, only the groups' share of those passes decides whether there is a drop.
test.each([
  {
    name: "one case that fails 3 of 6 runs",
    runs: 6,
    failingRuns: { 0: [2, 4, 6] },
    // Of 30 ordered pairs of runs, 3 x 3 go from a pass to a fail (10 points).
    single: "| 1 | 30 | 30.0% | 30.0% |",
    // Of 20 splits, 10 lose something, but only 1 loses all three (10 points).
    triple: "| 3 | 20 | 50.0% | 5.0% |",
    verdict: "Scores barely vary",
  },
  {
    name: "one case that fails 8 of 10 runs",
    runs: 10,
    failingRuns: { 0: [1, 2, 3, 4, 6, 7, 8, 9] },
    // 2 x 8 of 90 pairs.
    single: "| 1 | 90 | 17.8% | 17.8% |",
    // Old needs both passes: 8 x 35 = 280 of 4,200. One pass: 2 x 28 x 20 = 1,120 more.
    triple: "| 3 | 4200 | 33.3% | 6.7% |",
    verdict: "Borderline",
  },
  {
    name: "every case failing together in 3 of 6 runs",
    runs: 6,
    failingRuns: Object.fromEntries(
      Array.from({ length: 10 }, (_, n) => [n, [1, 2, 3]]),
    ),
    single: "| 1 | 30 | 30.0% | 30.0% |",
    triple: "| 3 | 20 | 50.0% | 50.0% |",
    verdict: "Scores vary",
  },
])("counts false alarms for $name", async (example) => {
  const { run } = await setUp({
    cases: 10,
    runs: example.runs,
    reply: failing(10, example.failingRuns),
  });

  const { note } = await run();

  expect(note).toContain(example.single);
  expect(note).toContain(example.triple);
  expect(note).toContain(`**${example.verdict}`);
});

test("shows the spread between runs and which cases flip", async () => {
  const { run } = await setUp({
    cases: 4,
    runs: 4,
    // The first case flips, the second always fails, the others always pass.
    reply: failing(4, { 0: [2, 3], 1: [1, 2, 3, 4] }),
  });

  const { note, results } = await run();

  expect(note).toContain("Pass rate per run: 75%, 50%, 50%, 75%");
  expect(note).toContain("Lowest 50%, highest 75%, average 62.5%");
  expect(note).toContain("1 of 4 cases flipped");
  const [flipping, failed] = results.settings.cases;
  expect(note).toContain(`| \`${flipping.slice(0, 7)}\` | 2 of 4 | yes |`);
  expect(note).toContain(`| \`${failed.slice(0, 7)}\` | 0 of 4 | no |`);
});

test("shows what a message and a grading cost, leaving failed calls apart", async () => {
  const { run } = await setUp({
    cases: 1,
    runs: 2,
    reply: (call, received) => ({
      ...answer(call === 2 ? "?" : isGrading(received) ? ALL_YES : "Fix it"),
      headers: { "cf-ai-neurons": isGrading(received) ? "6" : `0.${call}` },
    }),
  });
  await run();

  const { note } = await run();

  // Messages were calls 1 and 4, at 0.1 and 0.4.
  expect(note).toContain("Per message written: 0.25 Neurons");
  expect(note).toContain("Per message graded: 6.00 Neurons");
  expect(note).toContain("In total: 18.50 Neurons, including 1 failed call");
});

test("a missing key names the variables to set, and makes no calls", async () => {
  const { run, received } = await setUp();

  await expect(run({ apiKey: "" })).rejects.toThrow(
    "Set CLOUDFLARE_API_KEY and CLOUDFLARE_ACCOUNT_ID",
  );
  expect(received).toHaveLength(0);
});

test("does not continue on other commits when the study data has changed", async () => {
  const { run, received } = await setUp({
    reply: (call) => (call === 2 ? answer("?") : undefined),
  });
  await run();
  const other = await studyFolder(2, "another");

  await expect(run({ studyData: other })).rejects.toThrow(
    "other settings or other study data",
  );
  expect(received).toHaveLength(2);
});
