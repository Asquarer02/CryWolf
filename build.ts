import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { build, type Metafile } from "esbuild";

const { metafile } = await build({
  entryPoints: {
    index: "src/main.ts",
    history: "src/history-main.ts",
    cli: "src/cli.ts",
  },
  bundle: true,
  tsconfig: "tsconfig.json",
  platform: "node",
  target: "node24",
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  logLevel: "info",
  metafile: true,
});
writeFileSync("dist/licenses.txt", licencesOf(metafile));

/** The licences of the packages in the build, which ask to be passed on with it. */
function licencesOf({ outputs }: Metafile): string {
  const filesOf = new Map<string, Set<string>>();
  for (const { inputs } of Object.values(outputs)) {
    for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
      const folder = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
      if (!folder || bytesInOutput === 0) continue;
      const files = filesOf.get(folder) ?? new Set();
      filesOf.set(folder, files.add(file));
    }
  }

  const parts = [...filesOf]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([folder, files]) => {
      const { name, version, license, author } = JSON.parse(
        readFileSync(`${folder}/package.json`, "utf8"),
      );
      const texts = [
        ownLicence(folder) ?? standardLicence(name, license, author),
        ...new Set([...files].sort().flatMap(noticesIn)),
        // undici holds a compiled copy of llhttp, without its licence.
        ...(name === "undici"
          ? [`llhttp:\n\n${mit("Copyright © 2018 Fedor Indutny")}`]
          : []),
      ];
      return `## ${name} ${version} (${license})\n\n${texts.join("\n\n")}\n`;
    });
  return `CryWolf's build contains code from these packages.\n\n${parts.join("\n")}`;
}

/** Also finds the licences of other projects' code inside the package. */
function ownLicence(folder: string): string | undefined {
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter(
      (file) =>
        !file.includes("node_modules/") &&
        /(?:^|\/)(?:licen[cs]e|notice|copying)(?:\.(?:md|txt))?$/i.test(file),
    )
    .sort();
  if (files.length === 0) return undefined;
  return files.map((file) => read(`${folder}/${file}`)).join("\n\n");
}

/** For a package that names its licence but leaves out the text. */
function standardLicence(
  name: string,
  license: string,
  author: string | { name: string },
): string {
  if (license !== "MIT" || !author) {
    throw new Error(`Add the licence of ${name} to build.ts by hand`);
  }
  const holder =
    typeof author === "string" ? author.replace(/ [<(].*/, "") : author.name;
  return mit(`Copyright (c) ${holder}`);
}

/** The text of our own licence, which is also MIT, with another holder. */
function mit(copyright: string): string {
  return read("LICENSE").replace(/^Copyright .*$/m, copyright);
}

/** Notices for code that a package took from elsewhere. The build drops them. */
function noticesIn(file: string): string[] {
  const comments =
    read(file).match(/(?:^[ \t]*\/\/.*\n?)+|\/\*[\s\S]*?\*\//gm) ?? [];
  return comments
    .filter((comment) =>
      /Redistribution and use|Permission is hereby granted|under the \S+ licen[cs]e/i.test(
        comment,
      ),
    )
    .map((comment) => comment.replace(/^[ \t]+/gm, "").trim());
}

function read(file: string): string {
  return readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim();
}
