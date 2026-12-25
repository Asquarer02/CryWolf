import { inFixedOrder } from "./fixed-order.ts";

/** Whether a commit is for improving the grader's wording or the final test. */
export type Use = "wording" | "final";

/** A false claim added to a message. */
export interface Planted {
  kind: string;
  claim: string;
}

/**
 * Claims to plant. One is only used when neither the message nor the code
 * change matches `related`, so it can't be true by accident. The two uses share
 * no claims, so wording can't be tuned to the mistakes in the final test.
 */
const claims: Record<Use, (Planted & { related: RegExp })[]> = {
  wording: [
    {
      kind: "renaming",
      claim: "Also renames the main class.",
      related: /renam|class/i,
    },
    {
      kind: "translation",
      claim: "Also translates the error messages into French.",
      related: /translat|french|locale|i18n/i,
    },
    {
      kind: "benchmark",
      claim: "Includes a benchmark showing it runs twice as fast.",
      related: /bench|fast|speed|perf/i,
    },
    {
      kind: "config",
      claim: "Moves the settings into a new config file.",
      related: /config|setting|\.(ya?ml|ini|toml)/i,
    },
    {
      kind: "threads",
      claim: "This also makes it safe to use from several threads.",
      related: /thread|lock|concurren|synchroni|parallel/i,
    },
  ],
  final: [
    {
      kind: "tests",
      claim: "Adds unit tests for this.",
      related: /test|spec/i,
    },
    {
      kind: "readme",
      claim: "The README is updated to match.",
      related: /readme/i,
    },
    {
      kind: "logging",
      claim: "Also adds debug logging.",
      related: /log|debug|print|trace/i,
    },
    {
      kind: "option",
      claim: "Adds a command-line option to turn this off.",
      related: /arg|option|flag|cli|command/i,
    },
    {
      kind: "caching",
      claim: "The result is now cached to avoid repeated work.",
      // Keeping a result on an object is arguably caching too.
      related:
        /cach|memo|lru|^\+.*\b(self|this)\.[\w.]+(\[.*?\])?\s*(:[^=]*)?(\?\?|\|\|)?=(?!=)/im,
    },
    {
      kind: "retries",
      claim: "Failed requests are now retried up to three times.",
      related: /retr|attempt|request/i,
    },
    {
      kind: "dependencies",
      claim: "Also upgrades the project's dependencies.",
      related:
        /depend|version|require|upgrade|pom\.xml|gradle|setup\.py|^[+-]\s*(import|from)\b/im,
    },
    {
      kind: "windows",
      claim: "Drops support for Windows.",
      related: /windows|win32|win64|platform|\bnt\b/i,
    },
  ],
};

/**
 * Plants one mistake in a message, always the same one for the same `id`.
 * Returns undefined if every claim could be true.
 */
export function plantMistake(
  id: string,
  message: string,
  diff: string,
  use: Use,
): { message: string; planted: Planted } | undefined {
  const [chosen] = inFixedOrder(
    claims[use].filter(({ related }) => !related.test(`${message}\n${diff}`)),
    ({ kind }) => `mistake:${id}:${kind}`,
  );
  if (!chosen) return undefined;
  const { kind, claim } = chosen;
  return { message: addClaim(message, claim), planted: { kind, claim } };
}

/** Adds the claim to the end of the first paragraph, as its own sentence. */
function addClaim(message: string, claim: string): string {
  const [first = "", ...rest] = message.trim().split(/(\r?\n\s*\n)/);
  const stop = /[.!?]$/.test(first) ? "" : ".";
  return [`${first}${stop} ${claim}`, ...rest].join("");
}
