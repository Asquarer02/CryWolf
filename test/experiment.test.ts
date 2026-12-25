import { execFileSync } from "node:child_process";
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { compareVersions } from "../lab/experiment/analysis.ts";
import {
  type ExperimentOptions,
  runExperiment,
} from "../lab/experiment/experiment.ts";
import { namesTheChange } from "../lab/experiment/names.ts";
import { printPower } from "../lab/experiment/power.ts";
import { SavedRun } from "../lab/experiment/saved.ts";
import type { Kind, Round } from "../lab/experiment/versions.ts";
import {
  answer,
  type Received,
  type Reply,
  standInProvider,
} from "./stand-in-provider.ts";

// Every code change and message here is made up.

const GRADER = "grader-a";
const QUESTIONS = {
  saysWhat: "What?",
  explainsWhy: "Why?",
  avoidsInventing: "True?",
};
// "Why?" doesn't count, so its answer says the opposite.
const YES = "1. Yes\n2. No\n3. Yes";
const NO = "1. No\n2. Yes\n3. Yes";
const GRADER_A = {
  grader: GRADER,
  model: "grader-name",
  questions: QUESTIONS,
  usable: ["saysWhat" as const, "avoidsInventing" as const],
};
const QUOTA_USED: Reply = {
  status: 429,
  // A long wait makes the client give up at once, as it does on a used-up quota.
  headers: { "retry-after": "7200" },
  body: { error: { message: "used up your daily free allocation" } },
};
const REFUSED: Reply = {
  status: 400,
  body: { error: { message: "too long" } },
};

const version = (id: string, kind: Kind, prompt = `Prompt ${id}.`) => ({
  id,
  name: id,
  kind,
  prompt,
});
const ROUND: Round = {
  change: "First prompts.",
  versions: [
    version("original", "original", "Prompt same."),
    version("copy", "same", "Prompt same."),
    version("reworded", "reworded"),
    version("small", "small"),
    version("obvious", "obvious"),
  ],
};
const CASES = 10;

/** What the stand-in provider knows about a call. */
interface Call {
  isGrading: boolean;
  prompt: string;
  /** The version's own text, such as "same". For a grading, that of its message. */
  version: string;
  /** The number of the code change. */
  n: number;
}

function read(received: Received): Call {
  const prompt = received.body.messages[0]?.content ?? "";
  return {
    isGrading: received.body.model === GRADER,
    prompt,
    version: /(?:Prompt|Message by) (\w+)/.exec(prompt)?.[1] ?? "",
    n: Number(/change (\d+)/.exec(prompt)?.[1]),
  };
}

function costing(text: string, neurons: number, model: string): Reply {
  return {
    ...answer(text, model),
    headers: { "cf-ai-neurons": String(neurons) },
  };
}

/** The small break fails 3 of 10 cases, and the obvious one all of them. */
const asPlanned = ({ version, n }: Call) =>
  version === "obvious" || (version === "small" && n < 3) ? NO : YES;

async function repository(): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), "experiment-repo-"));
  await mkdir(join(repo, "src"));
  await writeFile(join(repo, "src", "code.ts"), "one");
  await writeFile(join(repo, "package-lock.json"), "{}");
  git(repo, "init", "--quiet");
  commitAll(repo);
  return repo;
}

function git(repo: string, ...args: string[]): string {
  const who = ["-c", "user.name=a", "-c", "user.email=a@example.com"];
  return execFileSync(
    "git",
    ["-C", repo, ...who, "-c", "commit.gpgsign=false", ...args],
    { encoding: "utf8" },
  ).trim();
}

function commitAll(repo: string) {
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "--message", "Change");
}

function studySet(diff = (n: number) => `+change ${n} cart_total END`) {
  return JSON.stringify({
    messages: [],
    commits: (["wording", "final"] as const).flatMap((use) => [
      ...Array.from({ length: CASES }, (_, n) => ({
        hash: `${use}${n}`,
        use,
        diff: `${diff(n)} ${use}`,
      })),
      { hash: `${use}-long`, use, diff: "x".repeat(1501) },
    ]),
  });
}

async function setUp({
  reply = () => undefined,
}: {
  reply?: (call: Call, number: number) => Reply | undefined;
} = {}) {
  let written = 0;
  const provider = await standInProvider((number, received) => {
    const call = read(received);
    const special = reply(call, number);
    if (special) return special;
    if (call.isGrading) return costing(asPlanned(call), 8, "grader-name");
    written += 1;
    return costing(
      `Message by ${call.version}, ${written}, on cart_total`,
      1,
      "writer-name",
    );
  });
  const repo = await repository();
  const outDir = await mkdtemp(join(tmpdir(), "experiment-out-"));
  const studyData = await mkdtemp(join(tmpdir(), "experiment-study-"));
  await writeFile(join(studyData, "labelled.json"), studySet());
  const run = async (
    command: ExperimentOptions["command"],
    overrides: Partial<ExperimentOptions> = {},
  ) => {
    const lines: string[] = [];
    const finished = await runExperiment({
      command,
      rounds: [ROUND],
      sizes: {
        rehearsal: { cases: CASES, runs: 1 },
        main: { cases: CASES, runs: 3 },
      },
      readGrader: async () => GRADER_A,
      baseUrl: provider.baseUrl,
      apiKey: "secret-key-123",
      repo,
      studyData,
      outDir,
      maxNeurons: 100_000,
      resamples: 20,
      log: (line) => lines.push(line),
      ...overrides,
    });
    return { finished, output: lines.join("\n") };
  };
  const note = () => readFile(join(outDir, "note.md"), "utf8");
  const readLines = async (folder: string, name: string) =>
    (await readFile(join(folder, name), "utf8"))
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
  const saved = (name: string) => readLines(outDir, name);
  const calls = () => provider.received.map(read);
  return {
    run,
    note,
    saved,
    readLines,
    received: provider.received,
    calls,
    repo,
    outDir,
    studyData,
  };
}

/** What each saved outcome of one kind is about. */
const placesOf = (
  lines: { type: string; version: string; run: number; case: string }[],
  type: string,
) =>
  lines
    .filter((line) => line.type === type)
    .map((line) => `${line.version} ${line.run} ${line.case}`);

test("the main run waits for a rehearsal on other commits", async () => {
  const { run, calls } = await setUp();

  await expect(run("main")).rejects.toThrow("Finish the rehearsal");
  expect(calls()).toHaveLength(0);

  expect((await run("rehearsal")).finished).toBe(true);
  // Four versions without the copy, each written and graded.
  const rehearsed = calls().map(({ prompt }) => prompt);
  expect(rehearsed).toHaveLength(4 * CASES * 2);
  expect(rehearsed.join()).not.toMatch(/END final|xxx/);

  expect((await run("main")).finished).toBe(true);
  const main = calls().slice(rehearsed.length);
  expect(main).toHaveLength(5 * CASES * 3 * 2);
  expect(main.map(({ prompt }) => prompt).join()).not.toMatch(
    /END wording|xxx/,
  );
});

test("the identical copy gets its own fresh answers", async () => {
  const { run, readLines, calls, studyData } = await setUp();
  await run("rehearsal");
  const before = calls().length;

  await run("main");

  const writing = calls()
    .slice(before)
    .filter(({ isGrading, version }) => !isGrading && version === "same");
  expect(writing).toHaveLength(2 * CASES * 3);
  const messages = await readLines(
    studyData,
    "experiment-messages-main-1.jsonl",
  );
  const texts = messages
    .filter(({ version }) => ["original", "copy"].includes(version))
    .map(({ text }) => text);
  expect(new Set(texts).size).toBe(2 * CASES * 3);
});

test("the grader is asked exactly as in its test, but only the settled questions count", async () => {
  const { run, calls, note } = await setUp();

  await run("rehearsal");

  const grading = calls().find(({ isGrading }) => isGrading);
  expect(grading?.prompt).toContain("1. What?\n2. Why?\n3. True?\n");
  // Every good message gets a no to the second.
  expect(await note()).toContain(
    "| Version | Passed | Names something (not counted) | What? | Why? (not counted) | True? |",
  );
  expect(await note()).toContain(
    "| original | 100.0% | 100.0% | 100.0% | 0.0% | 100.0% |",
  );
});

test("whether a message names something from the change is shown, but only the grader decides", async () => {
  const { run, saved, note } = await setUp({
    reply: ({ isGrading, version }) =>
      isGrading
        ? costing(YES, 8, "grader-name")
        : costing(
            version === "obvious" ? "Update tests" : "Rename cart_total",
            1,
            "writer-name",
          ),
  });

  await run("rehearsal");

  const graded = (await saved("rehearsal-1.jsonl")).filter(
    ({ type }) => type === "graded",
  );
  for (const { version, answers, namesTheChange } of graded) {
    expect(answers).toEqual([true, false, true]);
    expect(namesTheChange).toBe(version !== "obvious");
  }
  expect(await note()).toContain(
    "| obvious | 100.0% | 0.0% | 100.0% | 0.0% | 100.0% |",
  );
  expect(await note()).toContain("Checked by code, but not counted:");
});

test.each([
  ["Rename getTotal", "+  return getTotal(cart)", true],
  ["Rename GetTotal.", "+  return getTotal(cart)", false],
  ["Give `retry` a limit", "+def retry(times):", true],
  ["Set timeout to 30", "+timeout = 30", true],
  ["Update pricing.py", "+++ b/shop/pricing.py", true],
  ["Update tests", "+++ b/tests/test_cart.py\n+tests = 3", false],
  ["Fix some stuff", "+# some stuff to fix", false],
  ["Add and update code", "+cart.add(1)\n+cart.update(2)", false],
  ["Print totals if needed", "+if (needed) print(1)", false],
])('"%s" for "%s" names something: %s', (message, diff, expected) => {
  expect(namesTheChange(message, diff)).toBe(expected);
});

test("a question that people disagree with the grader on can't be used", async () => {
  const { run, calls } = await setUp();

  await expect(
    run("rehearsal", {
      readGrader: async () => ({ ...GRADER_A, usable: ["saysWhat"] }),
    }),
  ).rejects.toThrow("avoidsInventing");
  expect(calls()).toHaveLength(0);
});

test("a run stopped by the daily quota resumes with nothing missing or repeated", async () => {
  let quota = Number.POSITIVE_INFINITY;
  const { run, saved, calls, note } = await setUp({
    reply: () => {
      quota -= 1;
      return quota < 0 ? QUOTA_USED : undefined;
    },
  });
  await run("rehearsal");
  const before = calls().length;

  // Odd, so that a message is left without its grading.
  quota = 101;
  const first = await run("main");
  expect(first.finished).toBe(false);
  expect(first.output).toContain("used up your daily free allocation");
  expect(await note()).toMatch(/Not finished: \d+ of 150 answers graded/);
  expect(await note()).not.toContain("Planted breaks");

  quota = Number.POSITIVE_INFINITY;
  expect((await run("main")).finished).toBe(true);

  const lines = await saved("main-1.jsonl");
  for (const type of ["written", "graded"]) {
    const places = placesOf(lines, type);
    expect(places).toHaveLength(150);
    expect(new Set(places).size).toBe(150);
  }
  // Only the calls already under way were refused.
  expect(calls().length - before).toBeLessThanOrEqual(300 + 4);

  const after = calls().length;
  const finished = await note();
  await run("main", { apiKey: "" });
  await run(undefined, { apiKey: "", studyData: "/nowhere" });
  expect(await note()).toBe(finished);
  expect(calls()).toHaveLength(after);
});

test("a crash while saving loses only that one result", async () => {
  const { run, saved, outDir } = await setUp();
  await run("rehearsal", { maxNeurons: 50 });
  await appendFile(join(outDir, "rehearsal-1.jsonl"), '{"type":"writ');

  expect((await run("rehearsal")).finished).toBe(true);

  const places = placesOf(await saved("rehearsal-1.jsonl"), "graded");
  expect(places).toHaveLength(40);
  expect(new Set(places).size).toBe(40);
});

test("one start stops at the Neurons it may use, and says what is left", async () => {
  const { run, calls } = await setUp();

  const first = await run("rehearsal", { maxNeurons: 45 });

  expect(first.finished).toBe(false);
  expect(first.output).toContain("40 of 40 answers left, about 1,351 Neurons");
  expect(first.output).toContain(
    "limit of 45 Neurons for the whole experiment",
  );
  // Five answers of 9, plus the calls already under way.
  expect(calls().length).toBeLessThanOrEqual(18);
  expect((await run("rehearsal")).output).toContain("(measured)");
});

test("the limit on Neurons counts earlier starts and the rehearsal", async () => {
  const { run, calls } = await setUp();
  // 40 answers at 9 each.
  await run("rehearsal", { maxNeurons: 200 });
  await run("rehearsal", { maxNeurons: 400 });
  expect(calls()).toHaveLength(80);

  const { finished } = await run("main", { maxNeurons: 370 });

  expect(finished).toBe(false);
  // Two more answers make 378, plus the calls already under way.
  expect(calls().length - 80).toBeLessThanOrEqual(8 + 4);
  const before = calls().length;
  await run("main", { maxNeurons: 370 });
  expect(calls()).toHaveLength(before);
});

test("the grader gets the settings it was tested with, and the note shows them", async () => {
  const { run, received, note } = await setUp();
  const extraBody = { chat_template_kwargs: { enable_thinking: false } };
  const tested = {
    grader: GRADER,
    extraBody,
    model: "grader-name",
    questions: QUESTIONS,
    usable: GRADER_A.usable,
  };
  await run("rehearsal", { readGrader: async () => tested });

  for (const { body } of received) {
    if (body.model === GRADER) expect(body).toMatchObject(extraBody);
    else expect(body).not.toHaveProperty("chat_template_kwargs");
  }
  expect(await note()).toContain('"enable_thinking":false');
  // Without them, it is another grader.
  await expect(run("main")).rejects.toThrow("other settings");
});

test("the grader gets as much room to think as in its test", async () => {
  const { run, received, note } = await setUp();
  const tested = {
    grader: GRADER,
    maxTokens: 2500,
    model: "grader-name",
    questions: QUESTIONS,
    usable: GRADER_A.usable,
  };
  await run("rehearsal", { readGrader: async () => tested });

  for (const { body } of received) {
    expect(body).toMatchObject({
      max_tokens: body.model === GRADER ? 2500 : 1500,
    });
  }
  expect(await note()).toContain("up to 2,500 tokens");
  await expect(run("main")).rejects.toThrow("other settings");
});

test("fewer calls can be made at once, for a provider that refuses more", async () => {
  // After the first refusal, only the calls already under way still arrive.
  const { run, calls } = await setUp({ reply: () => QUOTA_USED });

  await run("rehearsal", { callsAtOnce: 1 });

  expect(calls()).toHaveLength(1);
});

test("the note says when the grader was accepted without passing its test", async () => {
  const { run, note } = await setUp();

  await run("rehearsal", {
    readGrader: async () => ({
      grader: GRADER,
      model: "grader-name",
      questions: QUESTIONS,
      usable: GRADER_A.usable,
      accepted: "The owner's reason.",
    }),
  });

  expect(await note()).toContain(
    "**The grader missed the bar in the grader test.** The owner's reason.",
  );
});

test("a run keeps to the commit it started from", async () => {
  const { run, saved, repo, calls } = await setUp();
  const commit = git(repo, "rev-parse", "HEAD");
  await run("rehearsal", { maxNeurons: 45 });
  expect((await saved("rehearsal-1.jsonl"))[0]).toMatchObject({ commit });
  const before = calls().length;

  await writeFile(join(repo, "src", "code.ts"), "two");
  await expect(run("rehearsal")).rejects.toThrow(/code has changed.*code\.ts/s);
  commitAll(repo);
  await expect(run("rehearsal")).rejects.toThrow("code has changed");
  await writeFile(join(repo, "src", "code.ts"), "one");
  await writeFile(join(repo, "src", "new.ts"), "new");
  await expect(run("rehearsal")).rejects.toThrow("new.ts");
  expect(calls()).toHaveLength(before);

  // Saving results in the repository changes no code.
  git(repo, "reset", "--quiet", "--hard", commit);
  git(repo, "clean", "--quiet", "--force");
  await writeFile(join(repo, "results.jsonl"), "{}");
  commitAll(repo);
  expect((await run("rehearsal")).finished).toBe(true);
});

test("a run can't start from code that isn't committed", async () => {
  const { run, repo, calls } = await setUp();
  await writeFile(join(repo, "src", "code.ts"), "two");

  await expect(run("rehearsal")).rejects.toThrow("Commit your code changes");
  expect(calls()).toHaveLength(0);
});

test("a run can't resume with other prompts or other code changes", async () => {
  const { run, studyData } = await setUp();
  await run("rehearsal", { maxNeurons: 45 });

  const [first, ...rest] = ROUND.versions;
  const changed = { ...ROUND, versions: [{ ...first, prompt: "x" }, ...rest] };
  await expect(
    run("rehearsal", { rounds: [changed as Round] }),
  ).rejects.toThrow("made with other prompts");

  await writeFile(
    join(studyData, "labelled.json"),
    studySet((n) => `+other ${n}`),
  );
  await expect(run("rehearsal")).rejects.toThrow("study data has changed");
});

test.each([
  { trouble: "written", fails: { isGrading: false }, reply: REFUSED },
  { trouble: "graded", fails: { isGrading: true }, reply: REFUSED },
  {
    trouble: "graded readably",
    fails: { isGrading: true },
    reply: costing("Sorry", 8, "grader-name"),
  },
])(
  "two code changes that can never be $trouble don't block the run",
  async ({ fails, reply }) => {
    const { run, note } = await setUp({
      reply: ({ isGrading, prompt, n }) =>
        isGrading === fails.isGrading && prompt.includes("END final") && n < 2
          ? reply
          : undefined,
    });
    await run("rehearsal");

    expect((await run("main")).finished).toBe(true);

    // Both changes, with 5 versions and 3 runs each.
    expect(await note()).toContain("30 answers could not be written or graded");
    expect(await note()).toContain("original: 6, copy: 6");
  },
);

test("the main run can't use other instructions than the rehearsal", async () => {
  const { run, saved, outDir } = await setUp();
  await run("rehearsal");
  const [settings, ...rest] = await saved("rehearsal-1.jsonl");
  await writeFile(
    join(outDir, "rehearsal-1.jsonl"),
    [{ ...settings, asking: "older" }, ...rest]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(""),
  );

  await expect(run("main")).rejects.toThrow("questions or instructions");
});

test("a crash while a run starts doesn't spoil its file", async () => {
  const { run, outDir } = await setUp();
  await writeFile(join(outDir, "rehearsal-1.jsonl"), '{"stage":"reh');

  expect((await run("rehearsal")).finished).toBe(true);
  expect((await run(undefined)).finished).toBe(true);
});

test("a run stops when another model answers", async () => {
  let isNew = false;
  const { run, saved } = await setUp({
    reply: (call) =>
      isNew && !call.isGrading ? costing("Hi", 1, "writer-2") : undefined,
  });
  await run("rehearsal", { maxNeurons: 45 });
  isNew = true;

  const { finished, output } = await run("rehearsal");

  expect(finished).toBe(false);
  expect(output).toContain("calls itself writer-2, not writer-name");
  const lines = await saved("rehearsal-1.jsonl");
  expect(lines.some(({ model }) => model === "writer-2")).toBe(false);
  // The quota it used is still counted.
  expect(lines).toContainEqual(
    expect.objectContaining({ reason: "other model", neurons: 1 }),
  );
  isNew = false;
  expect((await run("rehearsal")).finished).toBe(true);
});

test("a failed call is tried again, then left out and never counted as a fail", async () => {
  const { run, calls, note, outDir } = await setUp({
    reply: ({ isGrading, version, n }) => {
      if (isGrading && version === "reworded" && n === 1) {
        return costing("words from the change", 8, "grader-name");
      }
      return !isGrading && version === "same" && n === 2 ? REFUSED : undefined;
    },
  });

  expect((await run("rehearsal")).finished).toBe(true);

  const refused = calls().filter(
    ({ isGrading, version, n }) => !isGrading && version === "same" && n === 2,
  );
  expect(refused).toHaveLength(3);
  expect(await note()).toContain("2 answers could not be written or graded");
  expect(await note()).toContain("| reworded | 100.0% |");
  expect(await note()).toContain("| original | 100.0% |");
  expect(
    await readFile(join(outDir, "rehearsal-1.jsonl"), "utf8"),
  ).not.toContain("words from the change");
});

test("the last answer left can't block the run by being refused", async () => {
  const { run, note } = await setUp({ reply: () => REFUSED });

  const { finished } = await run("rehearsal", {
    rounds: [{ ...ROUND, versions: ROUND.versions.slice(0, 1) }],
    sizes: {
      rehearsal: { cases: 1, runs: 1 },
      main: { cases: 1, runs: 1 },
    },
  });

  expect(finished).toBe(true);
  expect(await note()).toContain("1 answer could not be written or graded");
});

test.each([
  { name: "refuses everything", reply: REFUSED, step: "both" },
  { name: "refuses every grading", reply: REFUSED, step: "grading" },
  {
    name: "gives only unreadable gradings",
    reply: costing("Sorry, too long", 8, "grader-name"),
    step: "grading",
  },
])("a provider that $name uses up no answer's tries", async (trouble) => {
  let isBroken = true;
  const { run, saved } = await setUp({
    reply: ({ isGrading }) =>
      isBroken && (trouble.step === "both" || isGrading)
        ? trouble.reply
        : undefined,
  });
  for (let start = 1; start <= 3; start += 1) {
    const { finished, output } = await run("rehearsal");
    expect(finished).toBe(false);
    expect(output).toContain("in a row");
    // A reply can quote the study's data.
    expect(output).not.toContain("Sorry");
  }
  isBroken = false;

  expect((await run("rehearsal")).finished).toBe(true);
  expect(placesOf(await saved("rehearsal-1.jsonl"), "graded")).toHaveLength(40);
});

test.each([undefined, "lots"])(
  "a run stops when the cost of its calls is reported as %s",
  async (cost) => {
    const { run, calls } = await setUp({
      reply: () => ({
        ...answer("Hi", "writer-name"),
        ...(cost && { headers: { "cf-ai-neurons": cost } }),
      }),
    });

    const { finished, output } = await run("rehearsal");

    expect(finished).toBe(false);
    expect(output).toContain("didn't report the Neurons");
    expect(calls().length).toBeLessThanOrEqual(4);
  },
);

test("prompts that don't behave as planned can't start the main run", async () => {
  const { run, note } = await setUp({
    // One case fails with the original, and none with the small break.
    reply: ({ isGrading, version, n }) =>
      isGrading && (version === "small" || version === "same")
        ? costing(version === "same" && n === 1 ? NO : YES, 8, "grader-name")
        : undefined,
  });
  await run("rehearsal");

  expect(await note()).toContain("Not ready for the main run");
  await expect(run("main")).rejects.toThrow(
    "small dropped -10 points, under -5",
  );

  const better = { ...ROUND, change: "A better break." };
  await expect(run("main", { rounds: [ROUND, better] })).rejects.toThrow(
    "Finish the rehearsal of round 2",
  );
});

test("the note judges every version, beside the simple rules, with the calls used", async () => {
  const { run, note, saved, outDir } = await setUp();
  await run("rehearsal");
  await run("main");
  // Makes one of the copy's 30 answers fail, then rebuilds from the raw results.
  const lines = (await saved("main-1.jsonl")).map((line) =>
    line.type === "graded" &&
    line.version === "copy" &&
    line.run === 1 &&
    line.case === "final5"
      ? { ...line, answers: [false, true] }
      : line,
  );
  await writeFile(
    join(outDir, "main-1.jsonl"),
    lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
  );
  await run(undefined);

  const text = await note();

  expect(text).toMatch(
    /\| copy \| 100\.0% \| 96\.7% \| -3\.3 \| .* \| Not enough tests, warns \| fails \| passes \| 120 \|/,
  );
  // Three of ten cases broke. Fewer than six can never be called real.
  expect(text).toMatch(
    /\| small \| 100\.0% \| 70\.0% \| -30\.0 \| .* \| Not enough tests, warns \| fails \| fails \| 120 \|/,
  );
  expect(text).toMatch(
    /\| obvious \| 100\.0% \| 0\.0% \| -100\.0 \| .* \| Worse, fails \| fails \| fails \| 120 \|/,
  );
  expect(text).toContain(
    "Of 2 breaks, CryWolf failed 1, only warned about a real drop in 0, and called no drop real in 1.",
  );
  // A break in every case is clear after one run of the three.
  expect(text).toContain(
    "| obvious | Worse, fails | Worse, fails | 120 | 40 |",
  );
  // The copy, the rewording and the small break use all three runs.
  expect(text).toContain(
    "it would have made 400 calls instead of 480, which is 16.7% fewer, and changed 0 of 4 verdicts",
  );
  // In every draw, the obvious break is clear after one run of the three.
  expect(text).toContain(
    "| obvious | 10 | 100.0% | 100.0% | 0.0% | 0.0% | 66.7% |",
  );
  expect(text).toContain("| small | 10 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |");
  // Every draw has the one bad answer on the old side, the new side or neither.
  expect(text).toMatch(/\| The same prompt \| 10 \| 0\.0% \| 0\.0% \| /);
  expect(text).toContain("| obvious | 10 | 100.0% | 0.0% | 100.0% | 100.0% |");
  // 150 answers at 9 each.
  expect(text).toContain("1,350 Neurons in total, or 9.00 for each answer");
  expect(text).toContain("## Limits");
});

test("the note counts a verdict that stopping early changes", async () => {
  const seen = new Set<number>();
  const { run, note } = await setUp({
    // Eight of 40 cases break, but only in the first run. That is a drop of
    // 20 points after one run, and of 6.7 after three.
    reply: ({ isGrading, version, prompt, n }) => {
      if (!isGrading || version !== "small" || !prompt.includes("END final")) {
        return undefined;
      }
      const isFirst = !seen.has(n);
      seen.add(n);
      return costing(isFirst && n < 8 ? NO : YES, 8, "grader-name");
    },
  });
  await run("rehearsal");
  const { studyFolder, cases } = await largerStudy(40);

  await run("main", {
    studyData: studyFolder,
    sizes: {
      rehearsal: { cases: CASES, runs: 1 },
      main: { cases, runs: 3 },
    },
    resamples: 1,
  });

  expect(await note()).toContain(
    "| small | No meaningful drop, warns | Worse, fails |",
  );
  expect(await note()).toContain("changed 1 of 4 verdicts");
});

test("a real drop under the limit counts as a warning, not a fail", async () => {
  const { run, note } = await setUp({
    // Six of 100 cases break, which is a real drop of 6 points.
    reply: ({ isGrading, prompt, version, n }) =>
      isGrading && prompt.includes("END final") && version === "small"
        ? costing(n < 6 ? NO : YES, 8, "grader-name")
        : undefined,
  });
  await run("rehearsal");
  const { studyFolder, cases } = await largerStudy(100);

  await run("main", {
    studyData: studyFolder,
    sizes: {
      rehearsal: { cases: CASES, runs: 1 },
      main: { cases, runs: 1 },
    },
    resamples: 5,
  });

  expect(await note()).toMatch(
    /\| small \| 100\.0% \| 94\.0% \| -6\.0 \| .* \| No meaningful drop, warns \| fails \| fails \|/,
  );
  expect(await note()).toContain(
    "Of 2 breaks, CryWolf failed 1, only warned about a real drop in 1, and called no drop real in 0.",
  );
});

test("the main run must get the models that were tested before it", async () => {
  let names = { writer: "writer-name", grader: "grader-2" };
  const { run, calls } = await setUp({
    reply: (call) =>
      call.isGrading
        ? costing(asPlanned(call), 8, names.grader)
        : costing(`Message by ${call.version} on cart_total`, 1, names.writer),
  });
  expect((await run("rehearsal")).output).toContain(
    "calls itself grader-2, not grader-name",
  );
  names = { writer: "writer-name", grader: "grader-name" };
  expect((await run("rehearsal")).finished).toBe(true);
  const before = calls().length;

  names = { writer: "writer-2", grader: "grader-name" };
  expect((await run("main")).output).toContain(
    "calls itself writer-2, not writer-name",
  );
  expect(calls().length - before).toBeLessThanOrEqual(4);
});

test("a break with too many missing answers counts as neither caught nor missed", async () => {
  const { run, note } = await setUp({
    reply: ({ isGrading, prompt, version, n }) =>
      isGrading &&
      prompt.includes("END final") &&
      version === "obvious" &&
      n < 4
        ? costing("Hmm", 8, "grader-name")
        : undefined,
  });
  await run("rehearsal");
  await run("main");

  const text = await note();

  expect(text).toContain("| obvious | Incomplete, warns | Incomplete, warns |");
  expect(text).toContain("called no drop real in 1, and couldn't judge 1.");
});

test("a rehearsal with too many missing answers can't start the main run", async () => {
  const { run } = await setUp({
    reply: ({ isGrading, version, n }) =>
      isGrading && version === "reworded" && n < 3
        ? costing("Hmm", 8, "grader-name")
        : undefined,
  });
  await run("rehearsal");

  await expect(run("main")).rejects.toThrow(
    "reworded is missing 3 of 10 answers",
  );
});

test("the note says when it was rebuilt with other code than the run's", async () => {
  const { run, note, repo } = await setUp();
  await run("rehearsal");
  await run("main");
  expect(await note()).not.toContain("code has changed");

  await writeFile(join(repo, "src", "code.ts"), "two");
  await run(undefined);

  expect(await note()).toContain("Some code has changed since the run");
});

test("messages and code changes never go into a repository", async () => {
  const { run, saved, repo, studyData, calls } = await setUp({
    // Repeats the code change instead of describing it.
    reply: ({ isGrading, prompt }) =>
      isGrading ? undefined : costing(prompt, 1, "writer-name"),
  });
  await run("rehearsal");
  expect(JSON.stringify(await saved("rehearsal-1.jsonl"))).not.toContain("END");

  const inside = join(repo, "study");
  await cp(studyData, inside, { recursive: true });
  await expect(run("read", { studyData: inside })).rejects.toThrow(
    "inside a Git repository",
  );
  const before = calls().length;
  await expect(run("main", { studyData: inside })).rejects.toThrow(
    "inside a Git repository",
  );
  expect(calls()).toHaveLength(before);
});

async function largerStudy(cases: number) {
  const studyFolder = await mkdtemp(join(tmpdir(), "experiment-study-"));
  await writeFile(
    join(studyFolder, "labelled.json"),
    JSON.stringify({
      messages: [],
      commits: Array.from({ length: cases }, (_, n) => ({
        hash: `final${n}`,
        use: "final",
        diff: `+change ${n} cart_total END final`,
      })),
    }),
  );
  return { studyFolder, cases };
}

test("writes answers for a person to read, outside the results", async () => {
  const { run, studyData, outDir } = await setUp();
  await expect(run("read")).rejects.toThrow("no graded answers");
  await run("rehearsal");

  const { output } = await run("read", { apiKey: "" });

  const file = join(studyData, "answers-to-read.md");
  // One pass for the original and the rewording, one of each for the small break, one fail.
  expect(output).toContain(`Wrote 5 answers to ${file}`);
  const text = await readFile(file, "utf8");
  expect(text).toMatch(/\+change \d cart_total END wording/);
  expect(text).toContain("Message by small");
  expect(text).toContain("- What? **No**");
  expect(text).toContain("- Why? (not counted) **Yes**");
  expect(outDir).not.toBe(studyData);
});

test("the plan's power is simulated without any calls", () => {
  const lines: string[] = [];
  printPower({ trials: 40, sizes: [60], log: (line) => lines.push(line) });

  const row = (change: string) =>
    lines
      .find((line) => line.includes("Steady") && line.includes(change))
      ?.split("|")
      .slice(4, 6)
      .map((cell) => Number.parseFloat(cell));
  expect(row("Nothing changed")?.[0]).toBeLessThan(10);
  expect(row("26% of cases break")?.[0]).toBeGreaterThan(75);
});

// The website and the READMEs take their figures from it.
test("the published note agrees with the published raw results", async () => {
  const folder = "lab/experiment";
  const text = await readFile(join(folder, "note.md"), "utf8");
  const saved = SavedRun.read(folder, "main", 1);
  if (!saved) throw new Error("There are no raw results.");
  const compared = await compareVersions(saved);

  expect(compared).toHaveLength(9);
  for (const { version, verdict, calls } of compared) {
    const row = text
      .split("\n")
      .find((line) => line.startsWith(`| ${version.name} |`));
    expect(row).toContain(`| ${verdict.numbers?.change.toFixed(1)} |`);
    expect(row).toContain(`| ${verdict.verdict}, `);
    expect(row).toContain(`| ${calls.toLocaleString("en")} |`);
  }
});
