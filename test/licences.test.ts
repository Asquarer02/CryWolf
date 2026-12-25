import { readdir, readFile } from "node:fs/promises";
import { expect, test } from "vitest";

const licences = await readFile("dist/licenses.txt", "utf8").catch(() => "");

/** The build starts the code of each package file with a comment that names it. */
const PACKAGE = /^\s*\/\/ (?:\S*\/)?node_modules\/((?:@[^/\s]+\/)?[^/\s]+)\//gm;

test("the build names the licence of every package that it contains", async () => {
  const packages = new Set<string>();
  for (const file of await readdir("dist")) {
    if (!file.endsWith(".cjs")) continue;
    const code = await readFile(`dist/${file}`, "utf8");
    for (const [, name = ""] of code.matchAll(PACKAGE)) packages.add(name);
  }

  expect(packages).toContain("@actions/core");
  const named = [...licences.matchAll(/^## (\S+) \S+ \(.+\)$/gm)];
  expect(new Set(named.map(([, name]) => name))).toEqual(packages);
});

test.each([
  ["a package's own licence file", "Copyright (c) 2025 Colin McDonnell"],
  ["code from Protocol Buffers", "// Copyright 2008 Google Inc."],
  ["code from protobuf.js", "// Copyright (c) 2016, Daniel Wirtz"],
  ["code from Node", "Copyright Joyent, Inc. and other Node contributors."],
  ["qs, copied into openai", "Nathan LaFreniere"],
  ["a JSON parser, copied into openai", "Promplate"],
  ["code from ws, used in undici", "Einar Otto Stangvik"],
  ["llhttp, compiled into undici", "Copyright © 2018 Fedor Indutny"],
  ["a package without a licence file", "Copyright (c) Amit Gupta"],
])("the licences include the notice of %s", (_, notice) => {
  expect(licences).toContain(notice);
});
