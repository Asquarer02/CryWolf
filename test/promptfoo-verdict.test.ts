import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { judgePromptfoo } from "../src/commands/promptfoo-verdict.ts";

/** Runs the command and returns what it printed. */
async function judge(...args: string[]) {
  const lines: string[] = [];
  const check = await judgePromptfoo(args, (line) => lines.push(line));
  return { check, output: lines.join("\n") };
}

// Promptfoo 0.128.0 wrote these files, with stand-ins for the model and the
// judge. Each test ran twice. The new prompt breaks all eight tests that forbid
// "Sure". One test's model and another's judge are always down.
const REAL = ["test/promptfoo/old.json", "test/promptfoo/new.json"];

test("two real Promptfoo files get a verdict", async () => {
  const { check, output } = await judge(...REAL);

  expect(check).toBe("fail");
  expect(output).toContain(
    "Worse: the drop is unlikely to be chance, and it is at or over your limit of 10 points.",
  );
  expect(output).toContain("Old prompt passed: 100%");
  expect(output).toContain("New prompt passed: 20%");
  expect(output).toContain("Difference: −80 points (95% interval: ");
  expect(output).toContain(
    '8 of 11 tests changed:\n  Wrong total {"change":"one"}: passed 2 of 2 before, 0 of 2 now\n  {"change":"two"}: passed',
  );
  expect(
    output,
  ).toContain(`new.json: 4 of 22 answers are missing or could not be graded. None of them counts as a failed answer.
  2 times: API error: 400 stand-in model is offline
  2 times: API error: 400 stand-in judge is offline`);
  expect(output).toContain('left out:\n  Added {"change":"fourteen"}');
  expect(output).not.toContain("WARNING");
});

/** Assertion results, as Promptfoo 0.124.0 and later write them. */
const YES = { pass: true, assertion: { type: "contains" } };
const NO = { pass: false, assertion: { type: "contains" } };
const GRADER_YES = { pass: true, assertion: { type: "llm-rubric" } };
const GRADER_NO = { pass: false, assertion: { type: "llm-rubric" } };
const GRADER_DOWN = {
  pass: false,
  reason: "grader is down",
  assertion: { type: "llm-rubric" },
  metadata: { graderError: true },
};

type Outcome = "pass" | "fail" | "error" | object[];

/** One test and what came of each repeat. The test can be described further. */
interface Test {
  name: string;
  runs: Outcome[];
  testCase?: object;
}

function tests(count: number, runs: Outcome[], prefix = "Test"): Test[] {
  return Array.from({ length: count }, (_, n) => ({
    name: `${prefix} ${n + 1}`,
    runs,
  }));
}

function row({ name, testCase }: Test, outcome: Outcome) {
  const parts =
    outcome === "pass" ? [YES] : outcome === "fail" ? [NO] : outcome;
  const isError = parts === "error";
  const success = !isError && parts.every((p) => "pass" in p && p.pass);
  return {
    promptIdx: 0,
    provider: { id: "a-model", label: "" },
    success,
    failureReason: isError ? 2 : success ? 0 : 1,
    ...(isError && { error: "429 Too many requests\n    at callApi" }),
    gradingResult: isError ? null : { pass: success, componentResults: parts },
    testCase: { description: name, vars: { input: name }, ...testCase },
  };
}

function resultsFile(given: Test[], rowExtra = {}, fileExtra = {}) {
  return {
    results: {
      version: 3,
      results: given.flatMap((t) =>
        t.runs.map((run) => ({ ...row(t, run), ...rowExtra })),
      ),
    },
    metadata: { promptfooVersion: "0.128.0" },
    ...fileExtra,
  };
}

/** Compares two files, given as tests or as whatever the file should contain. */
async function compare(
  old: Test[] | object | string,
  now: Test[] | object | string,
  ...options: string[]
) {
  const folder = await mkdtemp(join(tmpdir(), "promptfoo-"));
  const files = [join(folder, "old.json"), join(folder, "new.json")] as const;
  for (const [n, content] of [old, now].entries()) {
    await writeFile(
      files[n as 0 | 1],
      typeof content === "string"
        ? content
        : JSON.stringify(
            Array.isArray(content) ? resultsFile(content) : content,
          ),
    );
  }
  const lines: string[] = [];
  let check: string | undefined;
  let failure: string | undefined;
  try {
    check = await judgePromptfoo([...files, ...options], (line) =>
      lines.push(line),
    );
  } catch (error) {
    failure = (error as Error).message.replaceAll(`${folder}/`, "");
  }
  return {
    check,
    failure,
    output: lines.join("\n").replaceAll(`${folder}/`, ""),
  };
}

test("repeats of one test count as one case", async () => {
  // Twenty separate cases that all dropped would be a clear "Worse".
  const { check, output } = await compare(
    tests(1, Array(20).fill("pass")),
    tests(1, Array(20).fill("fail")),
  );

  expect(check).toBe("warn");
  expect(output).toContain("Not enough tests: ");
  expect(output).toContain("Tests in both files: 1, run up to 20 times each.");
});

test("a provider error counts as missing, not as a failed answer", async () => {
  const { check, output } = await compare(tests(50, ["pass", "pass"]), [
    ...tests(40, ["pass", "pass"]),
    ...tests(50, ["pass", "error"]).slice(40),
  ]);

  expect(check).toBe("pass");
  expect(output).toContain("New prompt passed: 100%");
  expect(output).toContain(
    "new.json: 10 of 100 answers are missing or could not be graded. None of them counts as a failed answer.",
  );
  expect(output).toContain("10 times: 429 Too many requests");
  expect(output).not.toContain("at callApi");
  expect(output).not.toContain("old.json: ");
});

test("too many provider errors give Incomplete and no pass rates", async () => {
  const { check, output } = await compare(
    tests(10, Array(4).fill("pass")),
    tests(10, ["fail", "fail", "error", "pass"]),
  );

  expect(check).toBe("warn");
  expect(output).toContain("Incomplete: too many");
  expect(output).not.toContain("passed:");
});

test("an answer that Promptfoo's grader could not grade doesn't lower the pass rate", async () => {
  const good = [YES, GRADER_YES];
  const { output } = await compare(tests(10, [good, good]), [
    ...tests(8, [good, good]),
    // Code already failed the first answer, so the grader's error is no excuse.
    {
      name: "Test 9",
      runs: [
        [NO, GRADER_DOWN],
        [YES, GRADER_YES],
      ],
    },
    // Unknown, so it counts as the other answer to this test.
    {
      name: "Test 10",
      runs: [
        [YES, GRADER_DOWN],
        [YES, GRADER_NO],
      ],
    },
  ]);

  // Eight tests with both, one with half, one with none: 8.5 of 10.
  expect(output).toContain("New prompt passed: 85%");
  expect(output).toContain("new.json: 1 of 20 answers are missing");
  expect(output).toContain("1 time: grader is down");
});

/** Promptfoo lists what is in a set again after the set. */
function set(pass: boolean, ...parts: object[]) {
  return [{ pass, componentResults: parts }, ...parts];
}

test.each([
  ["the test", { threshold: 0.7 }, [NO, GRADER_DOWN]],
  [
    "a set of assertions",
    { assert: [{ type: "assert-set", threshold: 0.5 }] },
    set(false, NO, GRADER_DOWN),
  ],
  [
    "the test's own scoring",
    { assertScoringFunction: "file://score.js" },
    [NO, GRADER_DOWN],
  ],
])(
  "with a threshold in %s, one failed assertion doesn't decide the answer",
  async (_, testCase, unknown) => {
    const judged = (...runs: object[][]) => [
      ...tests(9, ["pass", "pass"]),
      { name: "Scored", runs, testCase },
    ];
    const { output } = await compare(
      judged([YES, GRADER_YES], [YES, GRADER_YES]),
      judged(unknown, [YES, GRADER_YES]),
    );

    expect(output).toContain("New prompt passed: 100%");
    expect(output).toContain("new.json: 1 of 20 answers are missing");
  },
);

test("without a threshold, a failure in a set decides the answer", async () => {
  const testCase = { assert: [{ type: "assert-set" }] };
  const { output } = await compare(
    [{ name: "A", runs: [set(true, YES, GRADER_YES)], testCase }],
    [{ name: "A", runs: [set(false, NO, GRADER_DOWN)], testCase }],
  );

  expect(output).toContain("New prompt passed: 0%");
});

test("an answer with no result at all is missing", async () => {
  // Up to at least 0.113, Promptfoo wrote an empty answer like this.
  const empty = resultsFile(tests(1, ["fail"], "Empty"), { failureReason: 0 });
  const file = resultsFile(tests(9, ["pass"]));
  file.results.results.push(...empty.results.results);
  const { output } = await compare(
    [...tests(9, ["pass"]), ...tests(1, ["pass"], "Empty")],
    file,
  );

  expect(output).toContain("New prompt passed: 100%");
  expect(output).toContain("new.json: 1 of 10 answers are missing");
});

test("a file with far fewer repeats than the other gives Incomplete", async () => {
  const { check, output } = await compare(
    tests(50, ["pass"]),
    tests(50, Array(5).fill("fail")),
  );

  expect(check).toBe("warn");
  expect(output).toContain("Incomplete: ");
  expect(output).toContain(
    "200 times: not in the file. Use the same --repeat for both files",
  );
});

test("a set's threshold doesn't excuse a failure outside the set", async () => {
  const testCase = {
    assert: [{ type: "assert-set", threshold: 0.5 }, { type: "equals" }],
  };
  const { output } = await compare(
    [{ name: "A", runs: [[...set(true, YES, GRADER_YES), YES]], testCase }],
    [{ name: "A", runs: [[...set(true, YES, GRADER_DOWN), NO]], testCase }],
  );

  expect(output).toContain("New prompt passed: 0%");
  expect(output).not.toContain("are missing");
});

test("a grader's error on an assertion without weight changes nothing", async () => {
  // Promptfoo always passes an assertion with a weight of 0.
  const ignored = { ...GRADER_DOWN, pass: true };
  const { output } = await compare(
    tests(9, [[YES, GRADER_YES]]),
    tests(9, [[GRADER_NO, ignored]]),
  );

  expect(output).toContain("New prompt passed: 0%");
  expect(output).not.toContain("are missing");
});

test("with a threshold, a grader's error is unknown even if the answer passed", async () => {
  // Keeping only the passes would make the prompt look better than it is.
  const passed = { ...row({ name: "A", runs: [] }, [YES, GRADER_DOWN]) };
  const rows = [
    { ...passed, success: true, failureReason: 0 },
    row({ name: "A", runs: [] }, [YES, GRADER_YES]),
    ...Array(4).fill(row({ name: "A", runs: [] }, [YES, GRADER_NO])),
  ].map((r) => ({ ...r, testCase: { ...r.testCase, threshold: 0.5 } }));
  const file = { results: { version: 3, results: rows } };
  const { output } = await compare(file, file);

  expect(output).toContain("New prompt passed: 20%");
  expect(output).toContain("new.json: 1 of 6 answers are missing");
});

test("a person's rating in Promptfoo counts, whatever the grader did", async () => {
  const human = { pass: false, assertion: { type: "human" } };
  const ratedGood = {
    ...row({ name: "Test 9", runs: [] }, [
      GRADER_DOWN,
      { ...human, pass: true },
    ]),
    success: true,
    failureReason: 0,
  };
  const file = resultsFile(tests(8, [[YES, GRADER_DOWN, human]]));
  file.results.results.push(ratedGood);
  const { output } = await compare(tests(9, [[YES, GRADER_YES]]), file);

  expect(output).toContain("New prompt passed: 11.1%");
  expect(output).not.toContain("are missing");
});

test.each([
  ["similar", "Similarity 0.41 is less than threshold 0.8", "400 is down"],
  ["not-similar", "Similarity 0.9 is greater than threshold 0.8", "400 down"],
  ["similar:euclidean", "Distance 0.9 is greater than threshold 0.8", "400"],
  ["context-faithfulness", "Faithfulness 0.20 is < 0.5", "400 is down"],
  ["webhook", "Webhook returned false", "Webhook error: 400"],
  ["webhook", "Too rude", "Webhook error: 400"],
])(
  "an error in %s is no failure, though Promptfoo doesn't mark it",
  async (type, no, error) => {
    const result = (pass: boolean, reason: string) => [
      { pass, reason, assertion: { type } },
    ];
    const yes = result(true, "Assertion passed");
    const { output } = await compare(tests(10, [yes]), [
      ...tests(8, [yes]),
      { name: "Test 9", runs: [result(false, no)] },
      { name: "Test 10", runs: [result(false, error)] },
    ]);

    expect(output).toContain(
      "1 of 10 answers are missing or could not be graded",
    );
    expect(output).toContain(`1 time: ${error}`);
    // Eight passes, one failure, and one that counts as the average of those.
    expect(output).toContain("New prompt passed: 88.9%");
  },
);

test("what a test remembers from earlier answers doesn't make it another test", async () => {
  // Up to at least 0.119.14, Promptfoo writes earlier answers into the vars.
  const remembering = (answer: string) =>
    resultsFile(
      [
        {
          name: "A",
          runs: ["pass"],
          testCase: {
            vars: { a: 1, _conversation: [{ output: answer }], saved: answer },
            options: { storeOutputAs: "saved" },
          },
        },
      ],
      {},
      { metadata: { promptfooVersion: "0.119.14" } },
    );
  const { output } = await compare(remembering("one"), remembering("two"));

  expect(output).toContain("Tests in both files: 1,");
  expect(output).not.toContain("only in");
});

test("a var that shares its name with a stored answer still tells tests apart", async () => {
  const given = ["one", "two"].map((summary) => ({
    name: summary,
    runs: ["pass" as const],
    testCase: { vars: { summary } },
  }));
  const storing = {
    name: "Stores",
    runs: ["pass" as const],
    testCase: { options: { storeOutputAs: "summary" } },
  };
  const { output } = await compare([...given, storing], [...given, storing]);

  expect(output).toContain("Tests in both files: 3,");
});

test("tests that name another model are other tests", async () => {
  // Promptfoo uses a test's own provider, but writes the config's to the row.
  const using = (id: string) => ({ testCase: { provider: { id } } });
  const strong = { name: "A", runs: ["pass" as const], ...using("strong") };
  const weak = { name: "A", runs: ["fail" as const], ...using("weak") };
  const oneFile = [strong, weak];

  expect((await compare([strong], [weak])).failure).toContain(
    "have no test in common",
  );
  expect((await compare(oneFile, oneFile)).output).toContain(
    "Tests in both files: 2, run up to 1 time each.",
  );
});

test("changed provider settings come with a warning", async () => {
  const using = (model: string) =>
    resultsFile(
      tests(9, ["pass"]),
      {},
      {
        config: { providers: [{ id: "file://p.js", config: { model } }] },
      },
    );
  const changed = await compare(using("a"), using("b"));
  const same = await compare(using("a"), using("a"));

  expect(changed.output).toContain(
    "WARNING: the providers in the two Promptfoo configs differ, so the prompt may not be the only thing that changed.",
  );
  expect(same.output).not.toContain("WARNING");
});

test("a threshold inside one assertion doesn't excuse its failure", async () => {
  const testCase = { assert: [{ type: "similar", threshold: 0.8 }] };
  const { output } = await compare(
    [{ name: "Similar", runs: [[YES, GRADER_YES]], testCase }],
    [{ name: "Similar", runs: [[NO, GRADER_DOWN]], testCase }],
  );

  expect(output).toContain("New prompt passed: 0%");
});

test("changed tests are listed, the biggest drop first", async () => {
  const { output } = await compare(
    [
      { name: "Same", runs: ["pass", "fail"] },
      { name: "Up", runs: ["fail", "pass"] },
      { name: "Down", runs: ["pass", "pass"] },
      { name: "Collapsed\u001b[2J", runs: ["pass", "pass"] },
    ],
    [
      { name: "Same", runs: ["fail", "pass"] },
      { name: "Up", runs: ["pass", "pass"] },
      { name: "Down", runs: ["pass", "fail"] },
      { name: "Collapsed\u001b[2J", runs: ["fail", "fail"] },
    ],
  );

  expect(output).toContain(`3 of 4 tests changed:
  Collapsed[2J {"input":"Collapsed\\u001b[2J"}: passed 2 of 2 before, 0 of 2 now
  Down {"input":"Down"}: passed 2 of 2 before, 1 of 2 now
  Up {"input":"Up"}: passed 1 of 2 before, 2 of 2 now`);
});

test("tests in only one file are listed and left out of the comparison", async () => {
  const { output } = await compare(
    [...tests(20, ["pass"]), { name: "Gone", runs: ["fail"] }],
    [
      ...tests(20, ["pass"]),
      { name: "Added", runs: ["fail"] },
      { name: "Added too", runs: ["fail", "error"] },
    ],
  );

  expect(output).toContain("Old prompt passed: 100%");
  expect(output).toContain("New prompt passed: 100%");
  expect(output).toContain("Tests in both files: 20,");
  expect(output).toContain(`1 test is only in old.json and was left out:
  Gone {"input":"Gone"}`);
  expect(output).toContain(`2 tests are only in new.json and were left out:
  Added {"input":"Added"}
  Added too {"input":"Added too"}`);
  expect(output).not.toContain("are missing");
});

test.each([
  ["assertions", { assert: [{ type: "contains", value: "a" }] }],
  ["threshold", { threshold: 0.5 }],
  ["options", { options: { transform: "output.trim()" } }],
  ["provider", { provider: "another-model" }],
])(
  "a test whose %s changed is no longer the same test",
  async (_, testCase) => {
    const { output } = await compare(
      [...tests(9, ["pass"]), { name: "Edited", runs: ["pass"] }],
      [...tests(9, ["pass"]), { name: "Edited", runs: ["pass"], testCase }],
    );

    expect(output).toContain("Tests in both files: 9,");
    expect(output).toContain("1 test is only in old.json");
    expect(output).toContain("1 test is only in new.json");
  },
);

test("a test is the same with another description, order or empty field", async () => {
  const { output } = await compare(
    [{ name: "A", runs: ["pass"], testCase: { vars: { a: 1, b: 2 } } }],
    [
      {
        name: "B",
        runs: ["pass"],
        testCase: { vars: { b: 2, a: 1 }, assert: [], options: {} },
      },
    ],
  );

  expect(output).toContain("Tests in both files: 1,");
  expect(output).not.toContain("only in");
});

test("the limit can be set", async () => {
  const { check, output } = await compare(
    tests(50, ["pass"]),
    [...tests(8, ["fail"]), ...tests(50, ["pass"]).slice(8)],
    "--biggest-ok-drop",
    "20",
  );

  expect(check).toBe("warn");
  expect(output).toContain(
    "No meaningful drop: the drop is real, but within your limit of 20 points.",
  );
});

test("files older than 0.124.0 come with a warning about grading errors", async () => {
  const from = (promptfooVersion: string) =>
    resultsFile(tests(9, ["pass"]), {}, { metadata: { promptfooVersion } });
  const { output } = await compare(from("0.123.1"), from("0.124.0"));
  // 0.113 didn't write its version.
  const unnamed = resultsFile(tests(9, ["pass"]), {}, { metadata: undefined });

  expect(output).toContain(
    "WARNING: old.json was made by a Promptfoo older than 0.124.0",
  );
  expect(output).not.toContain("WARNING: new.json");
  expect((await compare(unnamed, unnamed)).output).toContain(
    "WARNING: new.json was made by a Promptfoo older than 0.124.0",
  );
});

const GOOD = tests(9, ["pass"]);
const NOT_RESULTS =
  "Save results with: promptfoo eval --repeat 3 --no-cache -o results.json";

test.each([
  ["text", "evalId,results", `new.json: is not JSON. ${NOT_RESULTS}`],
  [
    "other JSON",
    { hello: 1 },
    `new.json: is not a Promptfoo results file. ${NOT_RESULTS}`,
  ],
  [
    "an old format",
    { results: { version: 2, results: [], table: {} } },
    "new.json: has version 2 of Promptfoo's results format, and CryWolf reads version 3. Run the tests again with a newer Promptfoo.",
  ],
  [
    "a future format",
    { results: { version: 4 } },
    "new.json: has version 4 of Promptfoo's results format, and CryWolf reads version 3.",
  ],
  [
    "a result without a needed field",
    resultsFile(GOOD, { success: undefined }),
    "new.json: results.results.0.success is missing or not what CryWolf expects. Try a Promptfoo version that CryWolf was tested with.",
  ],
  ["no results", resultsFile([]), "new.json: has no results"],
  [
    "several prompts or models",
    {
      results: {
        version: 3,
        results: [0, 1].map((promptIdx) => ({
          ...row({ name: "A", runs: [] }, "pass"),
          promptIdx,
        })),
      },
    },
    "new.json: has results for 2 combinations of prompt and model, and CryWolf compares one with one. Run Promptfoo for one at a time, using --filter-prompts and --filter-providers.",
  ],
  [
    "another model",
    resultsFile(GOOD, { provider: { id: "b-model" } }),
    "old.json has answers from a-model, but new.json has them from b-model. Compare prompts with the same model.",
  ],
  [
    "no test in common",
    resultsFile(tests(9, ["pass"], "Other")),
    "old.json and new.json have no test in common. A test is the same if its vars, assertions, threshold, options and own provider are.",
  ],
])("a file with %s gives a clear error", async (_, file, message) => {
  const { failure, output } = await compare(GOOD, file);

  expect(failure).toBe(message);
  expect(output).toBe("");
});

test.each([
  [[], "Name two results files: crywolf promptfoo <old results> <new results>"],
  [["old.json"], "Name two results files: "],
  [["a.json", "b.json", "c.json"], "Name two results files: "],
  [[...REAL, "--biggest-ok-drop", "ten"], "--biggest-ok-drop must be a number"],
  [[...REAL, "--biggest-ok-drop", "101"], "--biggest-ok-drop must be a number"],
  [[...REAL, "--biggest-ok-drop", ""], "--biggest-ok-drop must be a number"],
  [["nowhere.json", "b.json"], "nowhere.json: can't be read (ENOENT)"],
])("%j explains how to use the command", async (args, message) => {
  await expect(judge(...args)).rejects.toThrow(message);
});
