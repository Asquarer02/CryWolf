// Reads figures from the notes that the lab generates from its raw results, so
// that no result is typed by hand. Anything missing stops the build.

/** From the last heading that starts like this to the next of its level. */
export function section(note: string, heading: string): string {
  const lines = note.split("\n");
  const start = lines.findLastIndex((line) => line.startsWith(heading));
  if (start < 0) throw new Error(`The note has no heading "${heading}".`);

  const level = heading.indexOf(" ");
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    const [, marks] = line.match(/^(#+) /) ?? [];
    return marks !== undefined && marks.length <= level;
  });
  return rest.slice(0, end < 0 ? undefined : end).join("\n");
}

/** The rows of the first table, by column. */
export function table<Column extends string>(
  text: string,
  columns: Column[],
): Record<Column, string>[] {
  const [first] = text.match(/^\|.*(\n\|.*)*/m) ?? [];
  if (!first) throw new Error(`There is no table with ${columns.join(", ")}.`);

  const [header = [], , ...rows] = first.split("\n").map((line) =>
    line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim().replaceAll("**", "")),
  );
  return rows.map((cells) => {
    const entries = columns.map((column) => {
      const value = cells[header.indexOf(column)];
      if (!value) throw new Error(`A table has nothing under "${column}".`);
      return [column, value];
    });
    return Object.fromEntries(entries);
  });
}

/** What the pattern's groups match. */
export function find(text: string, pattern: RegExp): string[] {
  const match = text.match(pattern);
  if (!match) throw new Error(`The note doesn't say ${pattern}.`);
  return match.slice(1);
}
