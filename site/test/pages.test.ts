import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import noiseTest from "../../lab/noise-test/results.json" with { type: "json" };

let folder: string;
let published: string;
let sample: string;

/** Builds the site and returns the text of all its pages and scripts. */
async function build(name: string, env: Record<string, string>) {
  const outDir = join(folder, name);
  await promisify(execFile)("npx", ["astro", "build", "--outDir", outDir], {
    env: { ...process.env, SAMPLE_RESULTS: "", ...env },
  });
  const files = await readdir(outDir, { recursive: true });
  const texts = files
    .filter((file) => /\.(html|js|css)$/.test(file))
    .map((file) => readFile(join(outDir, file), "utf8"));
  return (await Promise.all(texts)).join("\n");
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "crywolf-site-"));
  // One after the other: Astro keeps its cache in one shared folder.
  published = await build("published", {});
  sample = await build("sample", { SAMPLE_RESULTS: "1" });
}, 120_000);

afterAll(() => rm(folder, { recursive: true, force: true }));

test("a normal build has no made-up results", () => {
  expect(published).toContain("The main experiment hasn’t run yet");
  expect(published).not.toMatch(/sample|made-up/i);
});

test("a sample build says that its results are made up", () => {
  expect(sample).toContain("Sample data. These results are made up.");
  expect(sample).toContain("Obvious break 1");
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
