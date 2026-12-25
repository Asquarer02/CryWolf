/** What `namesTheChange` checks, as the note says it. Change both together. */
export const NAME_CHECK =
  "The message names something in the code change, such as a function, class, setting or file.";

const WORD = /[A-Za-z_$][\w$]*/g;
/** Written as no ordinary word is: getTotal, cart_total, HTTP or utf8. */
const LOOKS_LIKE_CODE =
  /[a-z\d][A-Z]|[A-Za-z\d]_[A-Za-z\d]|[A-Z]{2}|[A-Za-z]\d/;
/** An ordinary word used as a name: defined, called, set, or beside a dot. */
const USED_AS_NAME =
  /(?:\b(?:def|class|function|interface|enum|struct|func)\s+|\.)([A-Za-z_$][\w$]*)|([A-Za-z_$][\w$]*)(?=\(|\s*=(?!=)|\.\w)/g;
/** These are names in many changes, but in a message they are usually just words. */
const EVERYDAY = new Set(
  "add change code create delete file files fix get make move remove set test tests update use catch for if is not or and in print return self switch this while".split(
    " ",
  ),
);

/**
 * Whether a message names something from its code change. It replaces the
 * grader's question about saying what changed, which missed the grader test's
 * bar. It can't tell whether the message says anything useful about that name.
 */
export function namesTheChange(message: string, diff: string): boolean {
  const names = new Set([
    ...wordsIn(diff).filter((word) => LOOKS_LIKE_CODE.test(word)),
    ...[...diff.matchAll(USED_AS_NAME)]
      .map(([, after, before]) => after ?? before ?? "")
      .filter((word) => word.length > 2 && !EVERYDAY.has(word.toLowerCase())),
  ]);
  return wordsIn(message).some((word) => names.has(word));
}

function wordsIn(text: string): string[] {
  return [...text.matchAll(WORD)].map(([word]) => word);
}
