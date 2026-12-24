import type { Checks } from "./config.ts";

/**
 * Runs the code checks on one answer and says what is wrong with it. Each
 * problem finishes a sentence that starts with "The answer". Space around the
 * answer is ignored, because models often end with a line break.
 */
export function findProblems(text: string, checks: Checks): string[] {
  const answer = text.trim();
  const problems: string[] = [];

  for (const wanted of checks.contains ?? []) {
    if (!answer.includes(wanted)) problems.push(`does not contain "${wanted}"`);
  }
  for (const pattern of checks.matches ?? []) {
    if (!new RegExp(pattern).test(answer)) {
      problems.push(`does not match ${pattern}`);
    }
  }
  if (checks.valid_json && !isJson(answer)) problems.push("is not valid JSON");
  if (checks.length) {
    const { min = 0, max = Number.POSITIVE_INFINITY } = checks.length;
    // Counts code points, so that most emoji are one character, not two.
    const length = [...answer].length;
    if (length < min) problems.push(`has ${length} characters, under ${min}`);
    if (length > max) problems.push(`has ${length} characters, over ${max}`);
  }
  return problems;
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}
