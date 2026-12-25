import { expect, test } from "vitest";
import { find, section, table } from "../src/results/notes.ts";

const note = `# Note

## Test, round 1

### Scores

| Name | Score |
| --- | --- |
| Old round | 1 |

## Test, round 2

Took 3 runs.

### Scores

| Name | Score |
| --- | --- |
| **First** | 2 of 4 |
| Second | 3 of 4 |

### Limits

Few cases.
`;

test("the last round is the one that counts", () => {
  const round = section(note, "## Test, round");
  expect(round).not.toContain("Old round");
  expect(round).toContain("Few cases.");
});

test("a section ends at the next heading of its level", () => {
  const scores = section(section(note, "## Test, round"), "### Scores");
  expect(scores).not.toContain("Few cases.");
  expect(table(scores, ["Name", "Score"])).toEqual([
    { Name: "First", Score: "2 of 4" },
    { Name: "Second", Score: "3 of 4" },
  ]);
});

test("numbers can be found in a sentence", () => {
  expect(find(note, /Took (\d+) (\w+)/)).toEqual(["3", "runs"]);
});

// Otherwise a page could be published with holes in it.
test("anything missing from a note stops the build", () => {
  expect(() => section(note, "### Costs")).toThrow("### Costs");
  expect(() => table(note, ["Name", "Calls"])).toThrow("Calls");
  expect(() => table("Few cases.", ["Name"])).toThrow("table");
  expect(() => find(note, /Cost (\d+)/)).toThrow("Cost");
});
