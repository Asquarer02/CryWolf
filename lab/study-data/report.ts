import type { Commit, LabelledSet } from "./label.ts";
import type { Use } from "./planted.ts";

const questions = {
  saysWhat: "Says what changed",
  explainsWhy: "Explains why",
};
const writers = { developer: "developer", ai: "AI" };
const uses = {
  wording: "For improving the wording",
  final: "For the final test",
};

/** Counts what was kept, dropped, planted and set aside, one line each. */
export function describeSet({ commits, messages }: LabelledSet): string[] {
  const originals = messages.filter(({ planted }) => !planted);
  const copies = messages.flatMap(({ planted }) => planted ?? []);
  const finalHashes = hashesFor("final", commits);
  const final = originals.filter(({ commit }) => finalHashes.has(commit));
  const total = commits.length * 2;
  const lines = [
    `Read ${commits.length} commits with ${total} messages`,
    "Answers where at least five of six raters clearly agree:",
  ];

  for (const [question, label] of entries(questions)) {
    for (const [writer, name] of entries(writers)) {
      const answered = (answer: boolean, among = originals) =>
        count(
          among,
          (message) =>
            message.writer === writer && message.answers[question] === answer,
        );
      const yes = answered(true);
      const no = answered(false);
      const dropped = commits.length - yes - no;
      lines.push(
        `  ${label}, ${name} messages: ${yes} yes, ${no} no, ${dropped} dropped (final test: ${answered(true, final)} yes, ${answered(false, final)} no)`,
      );
    }
  }
  lines.push(
    `Messages with at least one agreed answer: ${originals.length} kept, ${total - originals.length} dropped`,
  );

  const plantable = count(
    originals,
    ({ answers }) => answers.saysWhat === true,
  );
  const kinds = [...new Set(copies.map(({ kind }) => kind))].sort();
  lines.push(
    `Copies with a planted mistake: ${copies.length} made, ${plantable - copies.length} skipped because every claim could be true`,
    `  ${kinds.map((name) => `${name} ${count(copies, ({ kind }) => kind === name)}`).join(", ")}`,
  );

  for (const [use, label] of entries(uses)) {
    const hashes = hashesFor(use, commits);
    const own = messages.filter(({ commit }) => hashes.has(commit));
    const planted = count(own, (message) => message.planted !== undefined);
    lines.push(
      `${label}: ${hashes.size} commits, ${own.length - planted} messages, ${planted} planted copies`,
    );
  }
  return lines;
}

function hashesFor(use: Use, commits: Commit[]): Set<string> {
  return new Set(
    commits.filter((commit) => commit.use === use).map(({ hash }) => hash),
  );
}

function count<T>(items: T[], matches: (item: T) => boolean): number {
  return items.filter(matches).length;
}

function entries<K extends string>(record: Record<K, string>): [K, string][] {
  return Object.entries(record) as [K, string][];
}
