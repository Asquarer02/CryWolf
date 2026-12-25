import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import noiseTest from "../../lab/noise-test/results.json" with { type: "json" };

let folder: string;
let published: string;
let results: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "crywolf-site-"));
  await promisify(execFile)("npx", ["astro", "build", "--outDir", folder]);
  const files = await readdir(folder, { recursive: true });
  const texts = files
    .filter((file) => /\.(html|js|css)$/.test(file))
    .map((file) => readFile(join(folder, file), "utf8"));
  published = (await Promise.all(texts)).join("\n");
  results = textOf(await readFile(join(folder, "results/index.html"), "utf8"));
}, 120_000);

/** What a visitor reads on a page, with one space between the pieces. */
function textOf(html: string): string {
  return html
    .replace(/<(style|script).*?<\/\1>/gs, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#39;|’/g, "'")
    .replace(/\s+/g, " ")
    .replace(/ (?=[,.%])/g, "");
}

afterAll(() => rm(folder, { recursive: true, force: true }));

test("no made-up results are published", () => {
  expect(published).not.toMatch(/sample data|made-up|made up/i);
});

// The expected lines are copied from lab/experiment/note.md.
test.each([
  "Identical copy 1 No meaningful drop, passes −2.2 (−8.7 to 4.4) Fails Passes 1,424",
  "Rewording 2 No meaningful drop, passes with a warning −8.7 (−15.7 to −1.2) Fails Fails 1,422",
  "Small break 1: a shortcut for tests Worse, fails −20.3 (−28.1 to −11.8) Fails Fails 1,429",
  "Small break 2: no rule against guessing Not enough tests, passes with a warning −4.3 (−10.5 to 2.1) Fails Passes 1,426",
])("the main experiment's verdicts are shown: %s", (row) => {
  expect(results).toContain(row);
});

test("what the main experiment found against CryWolf is said openly", () => {
  expect(results).toContain("With 120 code changes, a simple rule did as well");
  expect(results).toContain("7.0% against 0.4%");
  expect(results).toContain("38.2% against 1.2%");
  expect(results).toContain("really scored 8.7 points lower");
  expect(results).toContain("caught only 21 of 27");
  expect(results).not.toMatch(/[a-z]\d+(-point|%| of )/);
  expect(results).toContain("They disagreed with 4, all of them passes");
});

test("the grader is compared with people and with the study's own graders", () => {
  expect(results).toContain(
    "Says what changed Developer 105 of 106 (99.1%) 21 of 27 (77.8%)",
  );
  expect(results).toContain("Of the 16 that we could compare, 2 reach 90%");
  expect(results).toContain("GPT-4, few-shot and chain of thought 102 of 106");
});

test("the noise test's figures match its note", async () => {
  const note = await readFile("../lab/noise-test/note.md", "utf8");
  const [, scores = ""] = note.match(/Pass rate per run: (.*)/) ?? [];
  const [, rate] = note.match(/flags ([\d.]+%) of comparisons/) ?? [];

  const shown = [...published.matchAll(/data-score="(\d+)"/g)];
  expect(shown.map(([, score]) => `${score}%`).join(", ")).toBe(scores);
  expect(published).toContain(rate);
});

test("the study's papers are credited", () => {
  expect(published).toContain("https://arxiv.org/abs/2507.10906");
  expect(published).toContain("https://arxiv.org/abs/2403.05188");
});

// They can quote the study's code changes, which we have no licence to publish.
test("no generated commit message is published", () => {
  for (const { message } of noiseTest.answers) {
    expect(published).not.toContain(message.text.slice(0, 40));
  }
});
