/** The header in which Cloudflare reports the quota that a call used. */
export const NEURONS_HEADER = "cf-ai-neurons";

/** The quota used, as far as the provider reported it. */
export function neurons(calls: { limits: Record<string, string> }[]): number {
  return calls.reduce(
    (sum, { limits }) => sum + Number(limits[NEURONS_HEADER] ?? 0),
    0,
  );
}

/** Model output is untrusted, so it goes in a code block that it cannot close. */
export function quote(text: string): string {
  const longestRun = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longestRun + 1);
  return `${fence}text\n${text.trim()}\n${fence}`;
}
