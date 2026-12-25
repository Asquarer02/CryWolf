import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { parse } from "yaml";
import { runAction } from "../src/action/run-action.ts";
import type { Runner } from "../src/action/runner.ts";
import type { Context } from "../src/github/pull-request.ts";
import { runHistory } from "../src/history/run-history.ts";
import { standInCache } from "./stand-in-cache.ts";
import { type Files, standInGitHub } from "./stand-in-github.ts";
import { answer, type Received, standInProvider } from "./stand-in-provider.ts";

const PROMPT = "prompts/commit.md";

test("a push to main adds a score to a page on a branch of its own", async () => {
  const { push, page, received } = await setUp({
    // Two of the three cases pass.
    reply: (input) => (input === "diff 3" ? "Roses" : "fix: it"),
  });

  const check = await push();

  expect(check.failures).toEqual([]);
  expect(page()).toContain("66.7%");
  expect(page()).toContain(PROMPT);
  // Three cases, three runs. The history itself asks no model.
  expect(received).toHaveLength(9);
});

test("answers that are already in the history don't add a second score", async () => {
  const { push, updateHistory, merge, scores } = await setUp();
  await push();

  // Nothing about the prompt changed, so CryWolf saved nothing new.
  await push({ "README.md": "Hello" });
  const again = await updateHistory(merge());

  expect(scores()).toHaveLength(1);
  expect(again.log.join()).toContain("already there");
});

test("each new set of answers adds a score, and earlier ones stay", async () => {
  let reply = "fix: it";
  const { push, cache, scores, page } = await setUp({ reply: () => reply });
  await push();
  reply = "Roses";
  await push({ [PROMPT]: "Write a poem." });
  // GitHub drops a cache that nobody used for a week. The next push makes new
  // answers with the same prompt.
  cache.clear();
  reply = "fix: it";
  await push({ [PROMPT]: "Write a poem." });

  expect(scores()).toEqual(["100%", "0%", "100%"]);
  expect(count(page(), 'class="dot')).toBe(3);
  // Only the second had another prompt than the one before it.
  expect(count(page(), 'class="dot new-prompt"')).toBe(1);
  // It works as a file on its own: nothing is loaded and nothing runs.
  expect(page()).not.toMatch(/<script|<link|<img|@import|url\((?!data:)/);
});

test("a weekly run adds a score, though checks don't reuse its answers", async () => {
  const { push, weekly, scores, page } = await setUp();
  await push();

  await weekly();

  expect(scores()).toEqual(["100%", "100%"]);
  expect(count(page(), 'class="flag"')).toBe(0);
  // A push finds the old set, which is no new score.
  await push();
  expect(scores()).toHaveLength(2);
});

test("a weekly run that finds a new model adds one score, and retired answers never return", async () => {
  let writer = "writer-1";
  let isDown = false;
  const { push, weekly, cache, scores, page } = await setUp({
    reply: () =>
      isDown
        ? { status: 400, body: { error: { message: "No" } } }
        : answer(writer === "writer-1" ? "fix: it" : "Roses", writer),
  });
  await push();
  writer = "writer-2";

  await weekly();

  expect(scores()).toEqual(["100%", "0%"]);
  expect(count(page(), 'class="flag"')).toBe(1);

  // Even if everything made since then is lost, the retired set stays out.
  const saved = cache.entriesOn("main");
  const [retired] = saved.keys();
  for (const name of [...saved.keys()]) {
    if (name !== retired && !name.includes("changed")) saved.delete(name);
  }
  isDown = true;
  await weekly();
  expect(scores()).toEqual(["100%", "0%"]);
});

test("undoing a prompt change makes its old answers the newest score again", async () => {
  const { push, scores } = await setUp({
    reply: (_, call) =>
      call.body.messages[0]?.content.includes("poem") ? "Roses" : "fix: it",
  });
  await push();
  await push({ [PROMPT]: "Write a poem." });
  await push();

  expect(scores()).toEqual(["100%", "0%", "100%"]);
});

test("running an old workflow run again doesn't bring its score back", async () => {
  const { push, updateHistory, merge, scores, page } = await setUp({
    reply: (_, call) =>
      call.body.messages[0]?.content.includes("poem") ? "Roses" : "fix: it",
  });
  await push();
  const [, commit = ""] = /\/commit\/(\w+)"/.exec(page()) ?? [];
  await push({ [PROMPT]: "Write a poem." });

  const check = await updateHistory({ ...merge(), sha: commit });

  expect(scores()).toEqual(["100%", "0%"]);
  expect(check.log.join()).toContain("newer commit");
});

test("losing the newest answers doesn't add the older ones again", async () => {
  const { push, updateHistory, merge, cache, scores } = await setUp();
  await push();
  const saved = cache.entriesOn("main");
  const [[key = "", text = ""] = []] = saved;
  const weekly = key
    .replace("answers", "weekly")
    .replace(/\d+$/, `${Date.now() + 1}`);
  saved.set(weekly, text);
  await updateHistory(merge());
  expect(scores()).toHaveLength(2);

  saved.delete(weekly);
  await updateHistory(merge());

  expect(scores()).toHaveLength(2);
});

test("answers are found when the address holds a variable", async () => {
  const { push, scores } = await setUp({
    repo: (url) => ({ "crywolf.yml": config(`${url}/\${ACCOUNT_ID}`) }),
  });

  await push();

  expect(scores()).toEqual(["100%"]);
});

test("a grader change is marked even if a score between had nothing to grade", async () => {
  let grader = "grader-1";
  let text = "fix: it";
  const { push, cache, page } = await setUp({
    cases:
      "- { input: diff 1, checks: { contains: fix }, questions: Is it good? }\n",
    repo: (url) => ({
      "crywolf.yml": config(url, `grader:\n  base_url: ${url}\n  name: grader`),
    }),
    reply: (_, { body }) =>
      body.model === "grader" ? answer("1. Yes", grader) : text,
  });
  await push();
  text = "Roses";
  cache.clear();
  await push();
  expect(count(page(), 'class="flag"')).toBe(0);

  text = "fix: it";
  grader = "grader-2";
  cache.clear();
  await push();

  expect(count(page(), 'class="flag"')).toBe(1);
  expect(flipping(page())[0]).toContain(
    "Changed result 2 times, 1 of them with the same prompt",
  );
});

test("a flip after a change of settings is not blamed on the case", async () => {
  let text = "fix: it";
  const { push, page, baseUrl } = await setUp({
    cases: contains("diff 1"),
    reply: () => text,
  });
  await push();
  text = "Roses";
  await push({
    "crywolf.yml": config(baseUrl).replace(
      "name: writer",
      "$&\n  max_tokens: 9",
    ),
  });

  expect(textOf(page())).toContain("The settings changed.");
  expect(flipping(page())[0]).toContain(
    "Changed result once, when the prompt, a model or the settings changed",
  );
});

test("a change of the writing model or the grader is marked", async () => {
  let writer = "writer-1";
  let grader = "grader-1";
  const { push, cache, page } = await setUp({
    cases: "- { input: diff 1, questions: Is it good? }\n",
    repo: (url) => ({
      "crywolf.yml": config(url, `grader:\n  base_url: ${url}\n  name: grader`),
    }),
    reply: (_, { body }) =>
      body.model === "grader"
        ? answer("1. Yes", grader)
        : answer("fix: it", writer),
  });
  const pushAgain = async () => {
    cache.clear();
    await push();
  };
  await push();
  await pushAgain();
  expect(count(page(), 'class="flag"')).toBe(0);

  writer = "writer-2";
  await pushAgain();
  expect(count(page(), 'class="flag"')).toBe(1);
  expect(textOf(page())).toContain(
    "The model that writes changed from writer-1 to writer-2",
  );

  grader = "grader-2";
  await pushAgain();
  expect(count(page(), 'class="flag"')).toBe(2);
  expect(textOf(page())).toContain(
    "The grader changed from grader-1 to grader-2",
  );
});

test("the cases that flip most often come first, and steady ones are left out", async () => {
  let round = 0;
  const { push, cache, page } = await setUp({
    cases: ["steady", "once", "always", "never"].map(contains).join(""),
    reply: (input) => {
      const passes =
        input === "steady" ||
        (input === "once" && round > 0) ||
        (input === "always" && round % 2 === 0);
      return passes ? "fix: it" : "Roses";
    },
  });
  for (round = 0; round < 4; round += 1) {
    cache.clear();
    // The last one also has another prompt.
    await push(round === 3 ? { [PROMPT]: "Write a poem." } : {});
  }

  const cases = flipping(page());
  expect(cases).toHaveLength(2);
  expect(cases[0]).toMatch(/^always/);
  expect(cases[0]).toContain(
    "Changed result 3 times, 2 of them with the same prompt, models and settings",
  );
  expect(cases[1]).toMatch(/^once/);
  expect(cases[1]).toContain("Changed result once");
});

test("a case whose runs disagree within one score is listed too", async () => {
  let calls = 0;
  const { push, page } = await setUp({
    reply: (input) => {
      if (input !== "diff 2") return "fix: it";
      calls += 1;
      return calls === 2 ? "Roses are red" : "fix: the second";
    },
  });

  await push();

  const cases = flipping(page());
  expect(cases).toHaveLength(1);
  expect(cases[0]).toContain("diff 2");
  expect(cases[0]).toContain("Its runs disagreed in 1 of 1 scores");
  // One answer of each kind shows what goes wrong.
  expect(cases[0]).toContain("Roses are red");
  expect(cases[0]).toContain("does not contain");
  expect(cases[0]).toContain("fix: the second");
});

test("a case that was edited starts afresh, and a renamed one doesn't", async () => {
  let passes = true;
  const { push, cache, page } = await setUp({
    cases: contains("diff 1"),
    reply: () => (passes ? "fix: it" : "Roses"),
  });
  await push();
  passes = false;
  await push({ "tests/cases.yml": contains("diff 1 with more") });
  expect(flipping(page())).toHaveLength(0);
  expect(textOf(page())).toContain("The cases changed");

  passes = true;
  cache.clear();
  await push({
    "tests/cases.yml": `${contains("diff 1 with more")}  name: Total\n`,
  });
  expect(flipping(page())[0]).toMatch(/^Total/);
});

test("model output and case names can't add anything to the page", async () => {
  const attack = `</pre></style><script>alert(1)</script><img src=x onerror="alert(2)">&lt;\u202e'`;
  let calls = 0;
  const { push, cache, page } = await setUp({
    cases: `- name: '<script>alert(3)</script>'\n  input: a\n  checks: { contains: "<b>fix</b>" }\n`,
    reply: () => {
      calls += 1;
      const good = calls % 2 === 0 ? "<b>fix</b>" : "";
      return answer(`${good}${attack}`, `<svg onload=alert(4)>${calls > 3}`);
    },
  });
  await push();
  cache.clear();
  await push();

  // Both kinds of answer, the case and the model are shown, as plain text.
  expect(count(textOf(page()), "alert(1)")).toBe(2);
  expect(textOf(page())).toContain("alert(3)");
  expect(textOf(page())).toContain("alert(4)");
  expect(page()).not.toMatch(/<script|<img|<svg onload|<b>|\u202e/);
  // A last line of defence, if escaping ever fails.
  expect(page()).toContain("default-src 'none'");
});

test("several prompts share one page, and each keeps its own scores", async () => {
  const { push, page } = await setUp({
    repo: (url) => ({
      "title.yml": config(url).replace(PROMPT, "prompts/title.md"),
      "prompts/title.md": "Write a title.",
    }),
    reply: (_, call) =>
      call.body.messages[0]?.content.includes("title") ? "Roses" : "fix: it",
  });

  await push({}, ["crywolf.yml", "title.yml"]);

  const [, first, second] = page().split("<h2");
  expect(first).toContain(PROMPT);
  expect(scoresIn(first)).toEqual(["100%"]);
  expect(second).toContain("prompts/title.md");
  expect(scoresIn(second)).toEqual(["0%"]);
});

test("no saved answers means no score, and the reason is given", async () => {
  const { updateHistory, merge, branch, baseUrl } = await setUp();

  const none = await updateHistory(merge());
  expect(none.notices.join()).toContain("no answers are saved");

  const off = await updateHistory(
    merge({ "crywolf.yml": config(baseUrl, "reuse_answers: false") }),
  );
  expect(off.notices.join()).toContain("reuse_answers is false");
  expect([...none.failures, ...off.failures]).toEqual([]);
  expect(branch()).toBeUndefined();
});

test.each(["pull_request", "pull_request_target"])(
  "a run that a %s started adds nothing, even from a fork's main",
  async (cause) => {
    const { updateHistory, merge, requests } = await setUp();

    const check = await updateHistory(merge(), { cause });

    expect(check.failures).toEqual([]);
    expect(check.notices.join()).toContain("only follows the default branch");
    expect(requests).toEqual([]);
  },
);

test("only the default branch is followed, however the run was started", async () => {
  const { push, updateHistory, merge, requests } = await setUp();
  await push();
  requests.splice(0);

  const started = await updateHistory(merge(), {
    causedBy: { head_branch: "feature" },
  });
  // Someone can start the workflow by hand on any branch.
  const byHand = await updateHistory({
    ...merge(),
    ref: "refs/heads/feature",
  });

  for (const { notices, failures } of [started, byHand]) {
    expect(notices.join()).toContain("only follows the default branch");
    expect(failures).toEqual([]);
  }
  expect(requests).toEqual([]);
});

test("the score belongs to the commit that was checked, not to a newer one", async () => {
  const { check, updateHistory, merge, page, scores } = await setUp();
  const checked = merge();
  await check(checked);
  // Something else was merged before the history could run.
  const newer = merge({ [PROMPT]: "Write a poem." });

  await updateHistory(newer, { causedBy: { head_sha: checked.sha } });

  expect(scores()).toEqual(["100%"]);
  expect(page()).toContain(`/commit/${checked.sha}"`);
});

test("changing a grader that no case uses adds no score", async () => {
  const { push, scores, baseUrl } = await setUp();
  await push();

  await push({
    "crywolf.yml": config(
      baseUrl,
      `grader:\n  base_url: ${baseUrl}\n  name: unused`,
    ),
  });

  expect(scores()).toHaveLength(1);
});

test("a config with stop_early works here too", async () => {
  const { push, scores } = await setUp({
    repo: (url) => ({ "crywolf.yml": config(url, "stop_early: true") }),
  });

  await push();

  expect(scores()).toEqual(["100%"]);
});

test("a flip that a half pass delayed still counts as one with another prompt", async () => {
  let passes = 2;
  let calls = 0;
  const { push, cache, page, baseUrl } = await setUp({
    cases: contains("diff 1"),
    reply: () => {
      calls += 1;
      return calls <= passes ? "fix: it" : "Roses";
    },
  });
  const pushWith = async (count: number, prompt: string) => {
    cache.clear();
    passes = count;
    calls = 0;
    await push({
      "crywolf.yml": config(baseUrl, "runs: 2"),
      [PROMPT]: prompt,
    });
  };
  await pushWith(2, "Prompt A");
  await pushWith(1, "Prompt B");
  await pushWith(0, "Prompt B");

  expect(flipping(page())[0]).toContain("Changed result once, when the prompt");
});

test("paths and questions are shown as plain text", async () => {
  const attack = `"'><script>alert(5)</script>`;
  const file = `prompts/${attack}.md`;
  let yes = true;
  const { push, cache, merge, updateHistory, page } = await setUp({
    cases: JSON.stringify([{ input: "a", questions: [`Is it ${attack}?`] }]),
    repo: (url) => ({
      [file]: "Write a commit message.",
      "crywolf.yml": JSON.stringify({
        prompt: file,
        cases: "tests/cases.yml",
        model: { base_url: url, name: "writer" },
        grader: { base_url: url, name: "grader" },
      }),
    }),
    reply: (_, { body }) =>
      body.model !== "grader" ? "Hello" : yes ? "1. Yes" : "1. No",
  });
  await push();
  yes = false;
  cache.clear();
  await push();

  expect(count(textOf(page()), "alert(5)")).toBeGreaterThanOrEqual(2);
  expect(page()).not.toContain("<script");
  expect(page()).not.toContain(`"'>`);
  expect((await updateHistory(merge())).failures).toEqual([]);
});

test("a damaged history is left alone", async () => {
  const { push, branch } = await setUp();
  await push();
  const files = branch() ?? {};
  files["history.json"] = '{"version":2}';

  const check = await push({ [PROMPT]: "Write a poem." });

  expect(check.failures.join()).toContain("history.json");
  expect(check.failures.join()).toContain("left alone");
  expect(branch()).toBe(files);
});

test("a workflow that may not write is told what to add", async () => {
  const { push } = await setUp({ canPush: false });

  const check = await push();

  expect(check.failures.join()).toContain('"contents: write"');
});

test("a long history draws the newest scores and lists them all", async () => {
  let round = 0;
  const { push, cache, page, scores } = await setUp({
    cases: contains("diff 1"),
    reply: () => (round === 0 ? "Roses" : "fix: it"),
  });
  for (; round < 42; round += 1) {
    cache.clear();
    await push();
  }

  expect(scores()).toHaveLength(42);
  expect(count(page(), 'class="dot')).toBe(40);
  expect(textOf(page())).toContain("newest 40 of 42 scores");
  // Its one flip is older than that.
  expect(flipping(page())).toHaveLength(0);
});

test("the workflow in the docs starts after the main one and names a real action", async () => {
  const docs = await readFile("docs/history.md", "utf8");
  const workflow = parse(/```yaml\n(name:[\s\S]*?)```/.exec(docs)?.[1] ?? "");
  const main = await readFile("docs/configuration.md", "utf8");

  for (const name of workflow.on.workflow_run.workflows) {
    expect(main).toContain(`name: ${name}\n`);
  }
  expect(workflow.permissions).toEqual({ contents: "write" });
  // Otherwise GitHub drops all but the newest waiting run, and its score.
  expect(workflow.concurrency.queue).toBe("max");
  const [step] = workflow.jobs.history.steps;
  expect(step.uses).toMatch(/^Asquarer02\/CryWolf\/history@/);
  const action = parse(await readFile("history/action.yml", "utf8"));
  await access(join("history", action.runs.main));
});

/** The scores in the table, oldest first. */
function scoresIn(html = ""): string[] {
  return [...html.matchAll(/<td class="score">(.*?)<\/td>/g)]
    .map(([, score = ""]) => score)
    .reverse();
}

/** The listed cases, as text. */
function flipping(page: string): string[] {
  return page.split('<li class="case">').slice(1).map(textOf);
}

function textOf(html: string): string {
  return html
    .replaceAll(/<style>[\s\S]*?<\/style>/g, "")
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** A repo that runs CryWolf and then its history on every push to `main`. */
async function setUp({
  reply = () => "fix: it",
  cases = ["diff 1", "diff 2", "diff 3"].map(contains).join(""),
  repo = () => ({}),
  canPush = true,
}: {
  /** The writer's answer to one input, or a whole reply. */
  reply?: (input: string, call: Received) => string | ReturnType<typeof answer>;
  cases?: string;
  /** More files on `main`. */
  repo?: (baseUrl: string) => Files;
  canPush?: boolean;
} = {}) {
  const provider = await standInProvider((_, call) => {
    const prompt = call.body.messages[0]?.content ?? "";
    const text = reply(prompt.split("\n\n").at(-1) ?? "", call);
    return typeof text === "string" ? answer(text) : text;
  });
  const files: Files = {
    "crywolf.yml": config(provider.baseUrl),
    [PROMPT]: "Write a commit message.",
    "tests/cases.yml": cases,
    ...repo(provider.baseUrl),
  };
  const github = await standInGitHub(files, { canPush });
  const cache = standInCache();
  const temp = await mkdtemp(join(tmpdir(), "crywolf-test-"));
  onTestFinished(() => rm(temp, { recursive: true }));
  const env = {
    RUNNER_TEMP: temp,
    ACCOUNT_ID: "account-1",
    GITHUB_SERVER_URL: "https://github.example",
  };

  /** Runs only the history, as GitHub does once the CryWolf workflow is done. */
  const updateHistory = async (
    context: Context,
    {
      configs = ["crywolf.yml"],
      cause = "push",
      causedBy = {},
    }: {
      configs?: string[];
      cause?: string;
      /** What differs in the run that started this one. */
      causedBy?: { head_branch?: string; head_sha?: string };
    } = {},
  ) => {
    const { runner, output } = standInRunner(configs);
    await runHistory(
      {
        runner,
        env,
        cache: cache.on("main"),
        context: {
          ...context,
          eventName: "workflow_run",
          payload: {
            ...context.payload,
            workflow_run: {
              event: cause,
              head_branch: "main",
              head_sha: context.sha,
              ...causedBy,
            },
          },
        },
      },
      "site/src/theme",
    );
    return output;
  };

  const page = () =>
    github.branch("crywolf-history")?.["crywolf-history.html"] ?? "";
  /** Runs only CryWolf itself. */
  const check = async (context: Context, configs?: string[]) => {
    const { runner, output } = standInRunner(configs ?? ["crywolf.yml"]);
    await runAction(runner, context, env, cache.on("main"));
    expect(output.failures).toEqual([]);
  };
  /** Runs the weekly check on `main` and then the history. */
  const weekly = async () => {
    const context = github.merge(files);
    const { runner } = standInRunner(["crywolf.yml"]);
    const cause = "schedule";
    await runAction(
      runner,
      { ...context, eventName: cause },
      env,
      cache.on("main"),
    );
    return updateHistory(context, { cause });
  };
  return {
    check,
    weekly,
    updateHistory,
    cache,
    merge: (changes: Files = {}) => github.merge({ ...files, ...changes }),
    /** Pushes changes to `main`, which starts CryWolf and then the history. */
    push: async (changes: Files = {}, configs = ["crywolf.yml"]) => {
      const context = github.merge({ ...files, ...changes });
      await check(context, configs);
      return updateHistory(context, { configs });
    },
    page,
    scores: () => scoresIn(page()),
    branch: () => github.branch("crywolf-history"),
    baseUrl: provider.baseUrl,
    received: provider.received,
    requests: github.requests,
  };
}

function standInRunner(configs: string[]) {
  const output = {
    log: [] as string[],
    notices: [] as string[],
    warnings: [] as string[],
    failures: [] as string[],
  };
  const inputs: Record<string, string> = {
    api_key: "secret-key-123",
    github_token: "github-token",
  };
  const runner: Runner = {
    info: (message) => output.log.push(message),
    notice: (message) => output.notices.push(message),
    warning: (message) => output.warnings.push(message),
    setFailed: (message) => output.failures.push(message),
    setSecret: () => {},
    summary: { addRaw: () => {}, write: async () => {} },
    getInput: (name) => inputs[name] ?? "",
    getMultilineInput: (name) => (name === "config" ? configs : []),
  };
  return { runner, output };
}

function config(baseUrl: string, more = "") {
  return `prompt: ${PROMPT}
cases: tests/cases.yml
model:
  base_url: ${baseUrl}
  name: writer
${more}`;
}

function contains(input: string): string {
  return `- input: ${input}\n  checks:\n    contains: fix\n`;
}
