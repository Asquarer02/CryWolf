import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { version } from "../package.json";

test.each(["README.md", "docs/configuration.md", "docs/history.md"])(
  "the examples in %s use this version",
  async (file) => {
    const text = await readFile(file, "utf8");
    const used = [
      ...text.matchAll(/Asquarer02\/CryWolf(?:\/history)?[@#](\S+)/g),
    ].map(([, tag]) => tag);

    // Version 1.0.0 has the tag v1.0.
    const tag = `v${version.split(".").slice(0, 2).join(".")}`;
    expect(new Set(used)).toEqual(new Set([tag]));
  },
);
