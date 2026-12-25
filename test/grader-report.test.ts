import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { reportOnGrader } from "../src/commands/grader-report.ts";
import { answer, type Reply, standInProvider } from "./stand-in-provider.ts";

const WHAT = "Does it say what changed?";
const WHY = "Does it explain why?";

interface Labelled {
  answer: string;
  labels: Record<string, string>;
}

/** Labelled answers, numbered so that the stand-in can tell them apart. */
function labelled(
  count: number,
  labels: Record<string, string>,
  start = 1,
): Labelled[] {
  return Array.from({ length: count }, (_, n) => ({
    answer: `Message ${start + n}.`,
    labels,
  }));
}

/**
 * Runs the command on a labels file, with a stand-in grader. `grade` gets the
 * number in the answer and returns the grader's reply.
 */
async function report(
  labels: Labelled[] | string,
  grade: (message: number) => string | Reply = () => "1. Yes",
  { env = {}, config = "" } = {},
) {
  const provider = await standInProvider((_, { body }) => {
    const prompt = body.messages[0]?.content ?? "";
    const reply = grade(Number(/Message (\d+)\./.exec(prompt)?.[1]));
    return typeof reply === "string" ? answer(reply) : reply;
  });
  const folder = await mkdtemp(join(tmpdir(), "grader-report-"));
  const configFile = join(folder, "crywolf.yml");
  const labelsFile = join(folder, "labels.yml");
  await writeFile(
    configFile,
    config ||
      `
prompt: prompt.md
cases: cases.yml
model: { base_url: "https://writer.example/v1", name: writer }
grader: { base_url: "${provider.baseUrl}", name: the-grader, max_tokens: 1500, extra_body: { top_k: 5 } }
`,
  );
  await writeFile(
    labelsFile,
    typeof labels === "string"
      ? labels
      : // JSON is YAML too.
        JSON.stringify(labels.map((l) => ({ input: "The change", ...l }))),
  );
  const lines: string[] = [];
  const failure = await reportOnGrader(
    [labelsFile, "--config", configFile],
    { GRADER_API_KEY: "grader-key-123", ...env },
    (line) => lines.push(line),
  ).then(
    () => undefined,
    (error: Error) => error.message.replaceAll(folder, ""),
  );
  return { output: lines.join("\n"), failure, received: provider.received };
}

test("agreement is reported separately for yes and no, for each question", async () => {
  const { output, received } = await report(
    [
      ...labelled(29, { [WHAT]: "yes", [WHY]: "no" }),
      ...labelled(20, { [WHAT]: "no", [WHY]: "yes" }, 30),
    ],
    // Wrong about one yes, and about every no to the first question.
    (n) => (n === 1 ? "1. No\n2. No" : `1. Yes\n2. ${n < 30 ? "No" : "Yes"}`),
  );

  // The intervals are Newcombe's published Wilson intervals (1998) for 1 of 29
  // (0.6% to 17.2%) and 0 of 20 (0% to 16.1%).
  expect(output).toContain(
    `${WHAT}
  You said yes: the grader agreed on 28 of 29, which is 97% (95% interval: 83% to 99%)
  You said no: the grader agreed on 0 of 20, which is 0% (95% interval: 0% to 16%)`,
  );
  expect(output).toContain(
    `${WHY}
  You said yes: the grader agreed on 20 of 20, which is 100% (95% interval: 84% to 100%)`,
  );
  expect(received).toHaveLength(49);
  expect(received[0]?.authorization).toBe("Bearer grader-key-123");
  expect(received[0]?.body).toMatchObject({
    model: "the-grader",
    max_tokens: 1500,
    top_k: 5,
  });
});

test("fewer than 20 labels of one kind give a warning instead of a percentage", async () => {
  const { output } = await report(
    [
      ...labelled(20, { [WHAT]: "yes" }),
      ...labelled(19, { [WHAT]: "no", [WHY]: "no" }, 21),
    ],
    (n) => (n <= 20 ? "1. Yes" : "1. No\n2. No"),
  );

  expect(output).toContain(
    `${WHAT}
  You said yes: the grader agreed on 20 of 20, which is 100% (95% interval: 84% to 100%)
  You said no: TOO FEW LABELS. The grader agreed on 19 of 19, but that says little. Label at least 1 more.`,
  );
  expect(output).toContain(
    `${WHY}
  You said yes: NO LABELS. Label at least 20.
  You said no: TOO FEW LABELS.`,
  );
});

test("every disagreement is listed with its place in the file and its answer", async () => {
  const long = `Message 3.\nSecond line\u001b[2J\u202e\u2066 ${"x".repeat(1000)}`;
  const { output } = await report(
    [
      ...labelled(2, { [WHAT]: "yes", [WHY]: "no" }),
      { answer: long, labels: { [WHAT]: "no" } },
    ],
    (n) => ["", "1. Yes\n2. No", "1. Yes\n2. Yes", "1. Yes"][n] ?? "",
  );

  expect(output).toContain(`The grader disagreed with you 2 times:

Answer 2: ${WHY}
  You said no, the grader said yes.
  | Message 2.

Answer 3: ${WHAT}
  You said no, the grader said yes.
  | Message 3.
  | Second line`);
  expect(output).not.toContain("Answer 1:");
  // A model's answer must not control the terminal or flood it.
  expect(output).not.toMatch(/(?!\n)[\p{Cc}\p{Bidi_Control}]/u);
  expect(output.length).toBeLessThan(1500);
});

test("full agreement is said plainly", async () => {
  const { output } = await report(labelled(1, { [WHAT]: "yes" }));

  expect(output).toContain(
    "The grader agreed with you on every answer it graded (1).",
  );
});

test("an answer the grader could not judge is left out, not counted as wrong", async () => {
  const { output, failure } = await report(
    labelled(21, { [WHAT]: "yes" }),
    (n) =>
      n === 4
        ? { status: 400, body: { error: { message: "Too \u202elong" } } }
        : "1. Yes",
  );

  expect(failure).toBeUndefined();
  expect(output).toContain("agreed on 20 of 20");
  expect(output).toContain(
    "WARNING: 1 of 21 answers could not be graded and is left out:\n  Answer 4: 400 Too long",
  );
});

test("no report is made when nothing could be graded", async () => {
  const { output, failure } = await report(
    labelled(3, { [WHAT]: "yes" }),
    () => ({ status: 401, body: { error: { message: "Wrong key" } } }),
  );

  expect(failure).toBe("The grader could not grade any answer: 401 Wrong key");
  expect(output).not.toContain(WHAT);
});

test("the example in the docs works as written", async () => {
  const docs = await readFile("docs/configuration.md", "utf8");
  const example = /```yaml\n(# tests\/labels\.yml\n[\s\S]*?)```/.exec(
    docs,
  )?.[1];

  const { failure, output, received } = await report(
    example ?? "",
    () => "1. Yes\n2. Yes",
  );

  expect(failure).toBeUndefined();
  expect(output).toMatch(/agreed on \d of \d/);
  expect(received.length).toBeGreaterThan(0);
});

test.each([
  [
    "a label that is not yes or no",
    `[{ input: a, answer: b, labels: { "Good?": yes } }, { input: a, answer: b, labels: { "Good?": maybe } }]`,
    {},
    "/labels.yml: answer 2: labels.Good? must be yes or no",
  ],
  [
    "an answer without labels",
    "[{ input: a, answer: b, labels: {} }]",
    {},
    "/labels.yml: answer 1: labels must answer at least one question",
  ],
  [
    "a missing key",
    `[{ input: a, answer: b, labels: { "Good?": yes } }]`,
    { env: { GRADER_API_KEY: "" } },
    "GRADER_API_KEY is not set. Set it to the key for your grader's provider.",
  ],
  [
    "a config without a grader",
    `[{ input: a, answer: b, labels: { "Good?": yes } }]`,
    {
      config: `{ prompt: p, cases: c, model: { base_url: "https://a.example", name: m } }`,
    },
    "/crywolf.yml: grader is missing",
  ],
])(
  "%s stops the command before any call",
  async (_, labels, setup, message) => {
    const { failure, received } = await report(labels, undefined, setup);

    expect(failure).toBe(message);
    expect(received).toHaveLength(0);
  },
);

test("a file that does not exist is named", async () => {
  await expect(
    reportOnGrader(
      ["labels.yml", "--config", "nowhere/crywolf.yml"],
      {},
      () => {},
    ),
  ).rejects.toThrow("nowhere/crywolf.yml: can't be read (ENOENT)");
});

test("forgetting the labels file shows how to use the command", async () => {
  await expect(reportOnGrader([], {}, () => {})).rejects.toThrow(
    "Name one labels file: crywolf grader-report <labels file>",
  );
});

test("a share is never rounded up to 100% when there was a disagreement", async () => {
  const { output } = await report(labelled(200, { [WHAT]: "yes" }), (n) =>
    n === 1 ? "1. No" : "1. Yes",
  );

  expect(output).toContain("agreed on 199 of 200, which is 99% (");
});
