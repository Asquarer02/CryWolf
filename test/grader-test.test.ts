import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  type GraderTestOptions,
  readSettledGrader,
  runGraderTest,
} from "../lab/grader-test/grader-test.ts";
import type { LabelledSet, Message } from "../lab/study-data/label.ts";
import { shortenWaits } from "./short-waits.ts";
import {
  answer,
  type Received,
  type Reply,
  standInProvider,
} from "./stand-in-provider.ts";

// Every message, commit and score here is made up.

const ALL_YES = "1. Yes\n2. Yes\n3. Yes";
const ROUND = {
  grader: "grader-a",
  guessedNeurons: 8,
  change: "First wording.",
  questions: {
    saysWhat: "What?",
    explainsWhy: "Why?",
    avoidsInventing: "True?",
  },
};
const QUOTA_USED: Reply = {
  status: 429,
  // A long wait makes the client give up at once, as it does on a used-up quota.
  headers: { "retry-after": "7200" },
  body: { error: { message: "used up your daily free allocation" } },
};

/** One commit for wording and one for the final test unless told otherwise. */
function studySet(messages: Partial<Message>[] = []): LabelledSet {
  const commit = (hash: string, use: "wording" | "final") => ({
    hash,
    use,
    diff: `+change of ${hash}`,
  });
  return {
    commits: [commit("w", "wording"), commit("f", "final")],
    messages: [
      madeUp({ commit: "w", message: "wording one" }),
      madeUp({ commit: "w", message: "wording two", writer: "ai" }),
      ...messages.map((message) => madeUp({ commit: "f", ...message })),
    ],
  };
}

let made = 0;
function madeUp(message: Partial<Message>): Message {
  made += 1;
  return {
    id: `message-${made}`,
    commit: "f",
    writer: "developer",
    message: `text ${made}`,
    answers: { saysWhat: true },
    ...message,
  };
}

/** `count` final-test messages by one writer, all with the same right answers. */
function group(
  count: number,
  writer: Message["writer"],
  answers: Message["answers"],
  text = "text",
) {
  return Array.from({ length: count }, (_, n) => ({
    writer,
    answers,
    message: `${text} ${writer} ${n}.`,
  }));
}

/** A reply that reports its cost, as Cloudflare's do. */
function costing(text: string): Reply {
  return { ...answer(text, "grader-a"), headers: { "cf-ai-neurons": "10" } };
}

const promptOf = (call: Received) => call.body.messages[0]?.content ?? "";

/** What the study's own graders gave, as the study's website would serve it. */
function graderFile(rows: [hash: string, what: number, why: number][]) {
  return [
    "hash,aveaged_what,aveaged_why",
    ...rows.map((r) => r.join(",")),
  ].join("\n");
}

async function setUp({
  set = studySet(group(3, "ai", { saysWhat: true })),
  reply = () => undefined,
  website = () => graderFile([["f", 4, 4]]),
}: {
  set?: LabelledSet;
  reply?: (call: number, received: Received) => Reply | undefined;
  website?: (url: string) => string | undefined;
} = {}) {
  const provider = await standInProvider((call, received) => ({
    ...(reply(call, received) ?? costing(ALL_YES)),
  }));
  const outDir = await mkdtemp(join(tmpdir(), "grader-out-"));
  const studyData = await mkdtemp(join(tmpdir(), "grader-study-"));
  await writeFile(join(studyData, "labelled.json"), JSON.stringify(set));
  const requests: string[] = [];
  const run = async (overrides: Partial<GraderTestOptions> = {}) => {
    const lines: string[] = [];
    const finished = await runGraderTest({
      use: "wording",
      rounds: [ROUND],
      baseUrl: provider.baseUrl,
      apiKey: "secret-key-123",
      studyData,
      outDir,
      maxNeurons: 100_000,
      log: (line) => lines.push(line),
      fetch: async (url) => {
        requests.push(url);
        const body = website(url);
        return new Response(body, { status: body === undefined ? 404 : 200 });
      },
      ...overrides,
    });
    return {
      finished,
      output: lines.join("\n"),
      note: await readFile(join(outDir, "note.md"), "utf8"),
    };
  };
  const saved = async (name: string) =>
    JSON.parse(await readFile(join(outDir, name), "utf8"));
  return {
    run,
    saved,
    outDir,
    studyData,
    requests,
    received: provider.received,
  };
}

test("improving the wording uses only the commits set aside for it", async () => {
  const { run, received } = await setUp();

  const { finished } = await run();

  expect(finished).toBe(true);
  const prompts = received.map(promptOf);
  expect(prompts).toHaveLength(2);
  for (const prompt of prompts) {
    expect(prompt).toContain("+change of w");
    expect(prompt).toMatch(/1\. What\?\n2\. Why\?\n3\. True\?/);
  }
});

test("a round can send more settings to the grader, such as to turn off its thinking", async () => {
  const { run, saved, received } = await setUp();
  const extraBody = { chat_template_kwargs: { enable_thinking: false } };

  const { note } = await run({ rounds: [{ ...ROUND, extraBody }] });

  expect(received[0]?.body).toMatchObject(extraBody);
  expect((await saved("wording-1.json")).extraBody).toEqual(extraBody);
  expect(note).toContain("enable_thinking");
  await expect(run({ rounds: [ROUND] })).rejects.toThrow("other settings");
});

test("a round can give the grader more room to think", async () => {
  const { run, received } = await setUp();

  const { note } = await run({ rounds: [{ ...ROUND, maxTokens: 2500 }] });

  expect(received[0]?.body).toMatchObject({ max_tokens: 2500 });
  expect(note).toContain("up to 2,500 tokens");
  await expect(run({ rounds: [ROUND] })).rejects.toThrow("other settings");
});

test("the final test starts only once its wording has been tried", async () => {
  const { run, received } = await setUp();

  await expect(run({ use: "final" })).rejects.toThrow("wording");
  expect(received).toHaveLength(0);

  await run();
  expect((await run({ use: "final" })).finished).toBe(true);
  expect(received.slice(2).map(promptOf).join()).not.toContain("change of w");
  expect(received).toHaveLength(5);
});

test("a run stopped by the daily quota resumes with nothing missing or repeated", async () => {
  let quota = 7;
  const { run, saved, received } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
    reply: () => {
      quota -= 1;
      return quota < 0 ? QUOTA_USED : undefined;
    },
  });
  await run();

  const first = await run({ use: "final" });
  expect(first.finished).toBe(false);
  expect(first.output).toContain("used up your daily free allocation");
  expect(first.note).toContain("5 of 30");
  // No result can be read off a test that is still running.
  const [, unfinished] = first.note.split(/^## /m);
  expect(unfinished).toMatch(/^Final test, round 1/);
  expect(unfinished).not.toContain("|");
  // At most the calls already under way are refused.
  expect(received.length).toBeLessThanOrEqual(2 + 5 + 4);

  quota = 1000;
  const second = await run({ use: "final" });
  expect(second.finished).toBe(true);
  const { gradings } = await saved("final-1.json");
  const ids = gradings.map((g: { message: string }) => g.message);
  expect(ids).toHaveLength(30);
  expect(new Set(ids).size).toBe(30);

  const calls = received.length;
  const third = await run({ use: "final", apiKey: "" });
  expect(third.note).toBe(second.note);
  expect(received).toHaveLength(calls);
});

test("one start stops at the Neurons it may use", async () => {
  const { run, received } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
  });
  await run();

  const { finished, output } = await run({ use: "final", maxNeurons: 50 });

  expect(finished).toBe(false);
  expect(output).toContain("limit of 50 Neurons");
  // Five gradings of 10, plus those already under way.
  expect(received.length - 2).toBeGreaterThanOrEqual(5);
  expect(received.length - 2).toBeLessThanOrEqual(8);
});

test("each start says how many gradings are left and what they should cost", async () => {
  const { run } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
  });

  expect((await run()).output).toContain(
    "2 gradings to make, about 16 Neurons at 8.0 each (a guess from a few test calls)",
  );
  expect((await run({ use: "final" })).output).toContain(
    "30 gradings to make, about 300 Neurons at 10.0 each (measured)",
  );
});

test("an unreadable reply is asked again, then left out and reported", async () => {
  const secret = "words from the study";
  const { run, saved, received, outDir } = await setUp({
    set: studySet(group(3, "ai", { saysWhat: true })),
    reply: (_, received) =>
      promptOf(received).includes("text ai 1.") ? costing(secret) : undefined,
  });
  await run();

  const { finished, note } = await run({ use: "final" });

  expect(finished).toBe(true);
  expect(received).toHaveLength(2 + 2 + 3);
  expect((await saved("final-1.json")).gradings).toHaveLength(2);
  expect(note).toContain("1 message got no usable grading in 3 tries");
  // Two gradings cost five calls' worth.
  expect(note).toContain("25.00 Neurons");
  // A reply can quote the study's data, which must not be published.
  for (const file of await readdir(outDir)) {
    expect(await readFile(join(outDir, file), "utf8")).not.toContain(secret);
  }
});

test("a dropped connection is retried", async () => {
  shortenWaits();
  const { run } = await setUp({
    reply: (call) =>
      call === 1 ? { body: "", instead: "hang up" } : undefined,
  });

  expect((await run()).finished).toBe(true);
});

test("changing the wording of a round that has started is refused", async () => {
  const { run } = await setUp();
  await run();

  const questions = { ...ROUND.questions, saysWhat: "Other?" };
  await expect(run({ rounds: [{ ...ROUND, questions }] })).rejects.toThrow(
    "wording-1.json was made with other settings",
  );
  const better = { ...ROUND, questions, change: "Clearer." };
  const { note } = await run({ rounds: [ROUND, better] });
  expect(note).toContain("Clearer.");
  expect(note).toContain("First wording.");
});

test("a run can't resume with other texts, but a finished one can still be rebuilt", async () => {
  const set = studySet(group(30, "ai", { saysWhat: true }));
  const { run, studyData } = await setUp({ set });
  await run();
  await run({ use: "final", maxNeurons: 50 });

  const final = set.messages.filter(({ commit }) => commit === "f");
  for (const message of final) message.message += " changed";
  await writeFile(join(studyData, "labelled.json"), JSON.stringify(set));

  await expect(run({ use: "final" })).rejects.toThrow(
    "final-1.json was made with other settings or other study data",
  );
  expect((await run()).finished).toBe(true);

  for (const message of set.messages) message.answers = { saysWhat: false };
  await writeFile(join(studyData, "labelled.json"), JSON.stringify(set));
  await expect(run({ use: undefined })).rejects.toThrow("other study data");
});

test("the final test refuses instructions that its wording was never tried with", async () => {
  const { run, studyData, received } = await setUp();
  await run();

  // Stands in for a change to the grader's own instructions, which also changes
  // what is sent but not the right answers.
  const file = join(studyData, "labelled.json");
  const set = await readFile(file, "utf8");
  await writeFile(file, set.replaceAll("wording one", "wording 1"));

  await expect(run({ use: "final" })).rejects.toThrow(
    "wording-1.json was made with other settings",
  );
  expect(received).toHaveLength(2);
});

test("a start stops when the cost of its calls isn't reported", async () => {
  const { run, saved, received } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
    reply: (call) => (call > 2 ? answer(ALL_YES) : undefined),
  });
  await run();

  const { finished, output } = await run({ use: "final" });

  expect(finished).toBe(false);
  expect(output).toContain("didn't report the Neurons it used");
  expect(received.length - 2).toBeLessThanOrEqual(4);
  // What was paid for is kept, without a made-up cost.
  const { gradings } = await saved("final-1.json");
  expect(gradings).toHaveLength(received.length - 2);
  expect(gradings[0].neurons).toBeNull();
});

const TOO_LONG: Reply = {
  status: 400,
  body: { error: { message: "too long" } },
};

test("a message the provider always refuses can't block the run", async () => {
  const { run, saved } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
    reply: (_, received) =>
      promptOf(received).includes("text ai 1.") ? TOO_LONG : undefined,
  });
  await run();

  const { finished, note } = await run({ use: "final" });

  expect(finished).toBe(true);
  expect((await saved("final-1.json")).gradings).toHaveLength(29);
  expect(note).toContain("1 message got no usable grading in 3 tries");
});

test("a provider that refuses everything uses up no message's tries", async () => {
  let isBroken = true;
  const { run, saved } = await setUp({
    set: studySet(group(30, "ai", { saysWhat: true })),
    reply: (call) => (isBroken && call > 2 ? TOO_LONG : undefined),
  });
  await run();

  for (let start = 1; start <= 3; start += 1) {
    const { finished, output } = await run({ use: "final" });
    expect(finished).toBe(false);
    expect(output).toContain("too long");
  }
  isBroken = false;
  expect((await run({ use: "final" })).finished).toBe(true);
  expect((await saved("final-1.json")).gradings).toHaveLength(30);
});

test("messages without a grading can stop a question from passing", async () => {
  const { run } = await setUp({
    set: studySet([
      ...group(30, "developer", { saysWhat: true }),
      ...group(30, "developer", { saysWhat: false }, "bad"),
      ...group(30, "ai", { saysWhat: true }),
      ...group(30, "ai", { saysWhat: false }, "bad"),
    ]),
    reply: (_, received) => {
      const prompt = promptOf(received);
      // Four of these 30 never get a readable reply.
      if (/text ai [0123]\./.test(prompt)) return costing("Hmm");
      return prompt.includes("bad")
        ? costing("1. No\n2. Yes\n3. Yes")
        : undefined;
    },
  });
  await run();

  const { note } = await run({ use: "final" });

  expect(note).toContain(
    "| Says what changed | AI | yes | 26 of 26 | 100.0% |",
  );
  expect(note).toContain("**Says what changed: can't tell.**");
});

test("a round can drop a question", async () => {
  const { run, received } = await setUp({
    reply: () => costing("1. Yes\n2. Yes"),
  });
  const { explainsWhy: _, ...questions } = ROUND.questions;

  await run({ rounds: [{ ...ROUND, questions }] });
  const { note } = await run({
    rounds: [{ ...ROUND, questions }],
    use: "final",
  });

  expect(promptOf(received[0] as Received)).toContain("1. What?\n2. True?\n");
  expect(note).toContain("- Explains why: dropped");
  expect(note).not.toContain("**Explains why");
});

test("the note is still written when the study's graders can't be read", async () => {
  const { run } = await setUp({ website: () => undefined });
  await run();

  const { finished, output, note } = await run({ use: "final" });

  expect(finished).toBe(true);
  expect(output).toContain(
    "Couldn't download gpt-4-0613_Zero-shot+unified.csv (HTTP 404)",
  );
  expect(note).toContain("Not compared");
  expect(note).toContain("| Says what changed | AI | yes | 3 of 3 |");
});

test("yes and no, and both writers, are counted apart and all need 90%", async () => {
  const yes = { saysWhat: true, explainsWhy: true };
  const no = { saysWhat: false, explainsWhy: false };
  const { run } = await setUp({
    set: studySet([
      ...group(20, "developer", yes, "good"),
      ...group(20, "developer", no, "bad"),
      ...group(20, "ai", yes, "good"),
      ...group(20, "ai", no, "bad"),
    ]),
    reply: (_, received) => {
      const prompt = promptOf(received);
      const good = prompt.includes("good");
      // Three of the AI's 20 bad messages wrongly get a yes for "why".
      const fooled = /bad ai [012]\./.test(prompt);
      const word = (value: boolean) => (value ? "Yes" : "No");
      return costing(`1. ${word(good)}\n2. ${word(good || fooled)}\n3. Yes`);
    },
  });
  await run();

  const { note } = await run({ use: "final" });

  expect(note).toContain(
    "| Says what changed | developer | yes | 20 of 20 | 100.0% |",
  );
  expect(note).toContain(
    "| Explains why | developer | no | 20 of 20 | 100.0% |",
  );
  expect(note).toContain("| Explains why | AI | no | 17 of 20 | 85.0% |");
  expect(note).toContain("**Says what changed: good enough.**");
  expect(note).toContain("**Explains why: below 90%, drop or replace it.**");
  expect(note).toContain("**Avoids inventing things: can't tell.**");
});

test("the study's own graders are scored on the same developer messages", async () => {
  const commits = Array.from({ length: 20 }, (_, n) => ({
    hash: `f${n}`,
    use: "final" as const,
    diff: "+x",
  }));
  const base = studySet();
  const { run, requests } = await setUp({
    set: {
      commits: [...base.commits, ...commits],
      messages: [
        ...base.messages,
        ...commits.map(({ hash }) => madeUp({ commit: hash })),
        ...commits.map(({ hash }) => madeUp({ commit: hash, writer: "ai" })),
      ],
    },
    // Scores of 2 are in the middle, so they are not a yes.
    website: () =>
      graderFile(commits.map(({ hash }, n) => [hash, n < 15 ? 2.3 : 2, 0])),
  });
  await run();
  expect(requests).toHaveLength(0);

  const { note } = await run({ use: "final" });
  expect(requests).toHaveLength(16);
  expect(note).toContain("| **CryWolf's grader** | 20 of 20 (100.0%) |");
  expect(note).toContain("| GPT-4, zero-shot | 15 of 20 (75.0%) |");

  await run({ use: "final" });
  expect(requests).toHaveLength(16);
});

test("the note rebuilds from the saved results without a key", async () => {
  const { run, received } = await setUp();
  await run();
  const { note } = await run({ use: "final" });
  const calls = received.length;

  const rebuilt = await run({ use: undefined, apiKey: "" });

  expect(rebuilt.finished).toBe(true);
  expect(rebuilt.note).toBe(note);
  expect(received).toHaveLength(calls);
});

test("the main experiment's quota is worked out from the measured cost", async () => {
  const { run } = await setUp();
  await run();

  const { note } = await run({ use: "final" });

  // 3,600 gradings at 10, and as many messages written at 0.85.
  expect(note).toContain("39,060 Neurons");
});

test("the settled grader keeps the settings it was tested with", async () => {
  const { run, studyData, outDir } = await setUp();
  const extraBody = { chat_template_kwargs: { enable_thinking: false } };
  const rounds = [{ ...ROUND, extraBody }];
  await run({ rounds });
  await run({ rounds, use: "final" });

  expect(await readSettledGrader({ rounds, studyData, outDir })).toMatchObject({
    extraBody,
  });
});

test("only a finished final test settles the grader, and only for questions that passed", async () => {
  const { run, studyData, outDir } = await setUp({
    set: studySet(
      (["developer", "ai"] as const).flatMap((writer) => [
        ...group(20, writer, { saysWhat: true, explainsWhy: true }, "good"),
        ...group(20, writer, { saysWhat: false, explainsWhy: false }, "bad"),
      ]),
    ),
    // Right about what changed, but always sees a reason.
    reply: (_, received) =>
      promptOf(received).includes("bad")
        ? costing("1. No\n2. Yes\n3. Yes")
        : undefined,
  });
  const settled = () =>
    readSettledGrader({ rounds: [ROUND], studyData, outDir });
  await run();
  await expect(settled()).rejects.toThrow("isn't settled yet");
  await run({ use: "final", maxNeurons: 50 });
  await expect(settled()).rejects.toThrow("isn't settled yet");

  await run({ use: "final" });

  expect(await settled()).toEqual({
    grader: "grader-a",
    model: "grader-a",
    questions: ROUND.questions,
    usable: ["saysWhat"],
  });
  // A question that missed the bar is only used if the owner accepted that.
  const accepted = "The owner's reason.";
  const round = { ...ROUND, accepted };
  expect(
    await readSettledGrader({ rounds: [round], studyData, outDir }),
  ).toMatchObject({ accepted, usable: Object.keys(ROUND.questions) });

  // A later round without a final test was only tried, so this one still counts.
  const tried = { ...ROUND, questions: { saysWhat: "Specific?" } };
  expect(
    await readSettledGrader({ rounds: [round, tried], studyData, outDir }),
  ).toMatchObject({ accepted, questions: ROUND.questions });

  // Stands in for a change to the grader's own instructions.
  const file = join(studyData, "labelled.json");
  const set = await readFile(file, "utf8");
  await writeFile(file, set.replaceAll("good ai 1.", "good ai one."));
  await expect(settled()).rejects.toThrow("made with other settings");
});

test("an example in a question can't come from a final-test message", async () => {
  const { run, received } = await setUp({
    set: studySet([{ message: "Tidy  up the Cart." }]),
  });
  const questions = {
    ...ROUND.questions,
    saysWhat: 'What? A vague one, such as "tidy up the cart", is a no.',
  };

  await expect(run({ rounds: [{ ...ROUND, questions }] })).rejects.toThrow(
    '"tidy up the cart" is also in a final-test message',
  );
  expect(received).toHaveLength(0);
});

test("a round with other settings isn't estimated from an earlier round's cost", async () => {
  const { run } = await setUp();
  await run();
  const extraBody = { thinking: true };

  const { output } = await run({
    rounds: [ROUND, { ...ROUND, extraBody, guessedNeurons: 50 }],
  });

  expect(output).toContain("at 50.0 each (a guess");
});

test("only messages with a right answer to an asked question are graded", async () => {
  const { run, received } = await setUp({
    set: studySet([
      { answers: { saysWhat: true } },
      { answers: { avoidsInventing: false } },
    ]),
    reply: () => costing("1. Yes"),
  });
  const rounds = [{ ...ROUND, questions: { saysWhat: "What?" } }];
  await run({ rounds });

  const { finished } = await run({ rounds, use: "final" });

  expect(finished).toBe(true);
  // Two wording messages, and one of the two final-test ones.
  expect(received).toHaveLength(3);
});
