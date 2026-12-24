/**
 * Everything but line breaks and tabs that can control a terminal, or show text
 * in another order than it is written.
 */
const CONTROLS = /(?![\n\t])[\p{Cc}\p{Bidi_Control}]/gu;

/** Makes text from outside safe to log, over several lines. */
export function withoutControls(text: string): string {
  return text.replaceAll(CONTROLS, "");
}

/** Also keeps logged text from starting a line with a workflow command. */
export function oneLine(text: string): string {
  return withoutControls(text.replaceAll(/\s+/g, " "));
}

export function shorten(text: string, longest: number): string {
  const characters = [...text];
  return characters.length > longest
    ? `${characters.slice(0, longest).join("")}…`
    : text;
}
