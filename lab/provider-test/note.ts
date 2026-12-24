import type { CallResult, TestResults } from "./provider-test.ts";

const NEURONS_HEADER = "cf-ai-neurons";

/** Builds the note from saved results only, so it cannot claim anything that was not measured. */
export function writeNote({ skipped, calls }: TestResults): string {
  const byModel = Map.groupBy(
    calls,
    (call) => `${call.provider}: ${call.requestedModel}`,
  );
  return `${[
    "# Provider test",
    "Generated from `results.json`.",
    skipped
      .map(
        ({ provider, reason }) => `- ${provider}: skipped, because ${reason}`,
      )
      .join("\n"),
    ...[...byModel].map(([title, modelCalls]) =>
      modelSection(title, modelCalls),
    ),
  ]
    .filter(Boolean)
    .join("\n\n")}\n`;
}

function modelSection(title: string, calls: CallResult[]): string {
  const answered = calls.filter((call) => call.outcome === "answered");
  const failed = calls.filter((call) => call.outcome === "failed");
  const facts = [
    failed.length === 0
      ? "Usable: yes, every call was answered"
      : `Usable: not shown, because ${failed.length} of ${calls.length} calls failed`,
    `${answered.length} of ${calls.length} calls answered, on ${calls[0]?.askedAt.slice(0, 10)}`,
    ...answerFacts(answered),
    ...quotaFacts(calls),
  ];

  return [
    `## ${title}`,
    facts.map((fact) => `- ${fact}`).join("\n"),
    ...failed.map((call) => `**${call.id}** failed:\n\n${quote(call.reason)}`),
    ...answered.map(
      (call) =>
        `**${call.id}**${call.expected ? ` (right answer: ${call.expected})` : ""}\n\n${quote(call.answer.text)}`,
    ),
  ].join("\n\n");
}

function answerFacts(
  answered: Extract<CallResult, { outcome: "answered" }>[],
): string[] {
  if (answered.length === 0) return [];
  const facts: string[] = [];

  const graded = answered.filter((call) => call.expected);
  const right = graded.filter(
    (call) => readYesNo(call.answer.text) === call.expected,
  );
  if (graded.length > 0) {
    facts.push(`${right.length} of ${graded.length} grading answers right`);
  }
  const cutOff = answered.filter(
    (call) => call.answer.finishReason === "length",
  ).length;
  if (cutOff > 0) {
    facts.push(
      `${cutOff} answer${cutOff > 1 ? "s" : ""} cut off by the token limit`,
    );
  }

  const names = new Set(
    answered.map(({ answer }) =>
      answer.model === null ? "none" : `\`${answer.model}\``,
    ),
  );
  const times = answered.map(({ answer }) => answer.responseTimeMs);
  const tokens = answered.flatMap(({ answer }) => answer.tokens ?? []);
  const input = tokens.reduce((total, used) => total + used.input, 0);
  const output = tokens.reduce((total, used) => total + used.output, 0);
  const unreported = answered.length - tokens.length;
  facts.push(
    `Returned model name: ${[...names].join(", ")}`,
    `Response time: ${Math.min(...times)} to ${Math.max(...times)} ms`,
    `Tokens reported: ${input} in, ${output} out${
      unreported > 0 ? ` (${unreported} answers without a token count)` : ""
    }`,
  );
  return facts;
}

function quotaFacts(calls: CallResult[]): string[] {
  const details = calls.map((call) =>
    call.outcome === "answered" ? call.answer : call,
  );
  const retries = details.reduce(
    (total, { attempts }) => total + attempts - 1,
    0,
  );
  const headers = details.flatMap(({ limits }) => Object.entries(limits));
  const neurons = headers.filter(([name]) => name === NEURONS_HEADER);
  // Later calls win, so this shows the latest state of each limit.
  const limits = new Map(headers.filter(([name]) => name !== NEURONS_HEADER));

  const facts = [`Retries needed: ${retries}`];
  if (neurons.length > 0) {
    const used = neurons.reduce((total, [, value]) => total + Number(value), 0);
    facts.push(`Cloudflare Neurons used: ${used.toFixed(2)}`);
  }
  facts.push(
    limits.size > 0
      ? `Limits reported in response headers: ${[...limits]
          .map(([name, value]) => `\`${name}\`: ${value}`)
          .join(", ")}`
      : "Limits reported in response headers: none",
  );
  return facts;
}

function readYesNo(text: string): "yes" | "no" | null {
  const word = text.match(/[a-z]+/i)?.[0].toLowerCase();
  return word === "yes" || word === "no" ? word : null;
}

/** Model output is untrusted, so it goes in a code block that it cannot close. */
function quote(text: string): string {
  const longestRun = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longestRun + 1);
  return `${fence}text\n${text.trim()}\n${fence}`;
}
