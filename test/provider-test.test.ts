import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { runProviderTest } from "../lab/provider-test/provider-test.ts";

type Reply = {
  status?: number;
  headers?: Record<string, string>;
  body: unknown;
};
type Received = {
  url: string;
  authorization: string | undefined;
  body: { model: string };
};

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A stand-in provider: a real HTTP server that speaks the OpenAI chat format. */
async function standInProvider(reply: (call: number) => Reply) {
  const received: Received[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    received.push({
      url: request.url ?? "",
      authorization: request.headers.authorization,
      body: JSON.parse(raw),
    });
    const { status = 200, headers = {}, body } = reply(received.length);
    response.writeHead(status, {
      "content-type": "application/json",
      ...headers,
    });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  closers.push(() => server.close());
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    received,
  };
}

function answer(text: string, model = "writer-2026-01"): Reply {
  return {
    body: {
      id: "x",
      object: "chat.completion",
      created: 0,
      model,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: text },
        },
      ],
      usage: { prompt_tokens: 120, completion_tokens: 15, total_tokens: 135 },
    },
  };
}

async function run(
  baseUrl: string,
  options: {
    env?: Record<string, string>;
    expected?: "yes" | "no";
    calls?: number;
    outDir?: string;
  } = {},
) {
  const outDir =
    options.outDir ?? (await mkdtemp(join(tmpdir(), "provider-test-")));
  const lines: string[] = [];
  await runProviderTest({
    env: options.env ?? { STANDIN_KEY: "secret-key-123" },
    providers: [
      {
        name: "Stand-in",
        keyVariable: "STANDIN_KEY",
        baseUrl: () => baseUrl,
        calls: Array.from({ length: options.calls ?? 1 }, (_, index) => ({
          id: `call-${index + 1}`,
          model: "writer-latest",
          prompt: "Write a commit message.",
          maxTokens: 50,
          ...(options.expected && { expected: options.expected }),
        })),
      },
    ],
    outDir,
    log: (line) => lines.push(line),
  });
  const files = await readdir(outDir);
  const saved = await Promise.all(
    files.map((file) => readFile(join(outDir, file), "utf8")),
  );
  return {
    outDir,
    output: lines.join("\n"),
    everything: [...lines, ...saved].join("\n"),
    results: JSON.parse(await readFile(join(outDir, "results.json"), "utf8")),
    note: await readFile(join(outDir, "note.md"), "utf8"),
  };
}

test("records the returned model name, tokens and response time with every answer", async () => {
  const provider = await standInProvider(() => answer("Fix login timeout"));

  const { results } = await run(provider.baseUrl);

  expect(provider.received[0]).toMatchObject({
    url: "/v1/chat/completions",
    authorization: "Bearer secret-key-123",
    body: { model: "writer-latest" },
  });
  expect(results.calls[0]).toMatchObject({
    provider: "Stand-in",
    outcome: "answered",
    requestedModel: "writer-latest",
    answer: {
      text: "Fix login timeout",
      model: "writer-2026-01",
      tokens: { input: 120, output: 15 },
      responseTimeMs: expect.any(Number),
    },
  });
});

test("skips a provider whose key is missing, and says which variable to set", async () => {
  const provider = await standInProvider(() => answer("unused"));

  const { output, note, results } = await run(provider.baseUrl, { env: {} });

  expect(provider.received).toHaveLength(0);
  expect(output).toContain("Stand-in: skipped, because STANDIN_KEY is not set");
  expect(note).toContain("Stand-in: skipped, because STANDIN_KEY is not set");
  expect(results.calls).toEqual([]);
});

test("records a call that still fails as failed, without inventing an answer", async () => {
  const provider = await standInProvider(() => ({
    status: 400,
    body: { error: { message: "No such model" } },
  }));

  const { results, note } = await run(provider.baseUrl);

  expect(results.calls[0]).toMatchObject({ outcome: "failed", status: 400 });
  expect(results.calls[0].reason).toContain("No such model");
  expect(results.calls[0]).not.toHaveProperty("answer");
  expect(note).toContain("0 of 1 calls answered");
});

test("retries when the provider is busy", async () => {
  const provider = await standInProvider((call) =>
    call === 1
      ? {
          status: 429,
          headers: { "retry-after-ms": "1" },
          body: { error: { message: "Slow down" } },
        }
      : answer("Fix login timeout"),
  );

  const { results } = await run(provider.baseUrl);

  expect(provider.received).toHaveLength(2);
  expect(results.calls[0]).toMatchObject({
    outcome: "answered",
    answer: { attempts: 2 },
  });
});

test("treats an empty answer as a failed call", async () => {
  const provider = await standInProvider(() => answer(""));

  const { results } = await run(provider.baseUrl);

  expect(results.calls[0]).toMatchObject({ outcome: "failed" });
  expect(results.calls[0].reason).toContain("empty answer");
});

test("never shows the key, even when the provider repeats it", async () => {
  const provider = await standInProvider(() => ({
    status: 401,
    headers: { "x-ratelimit-echo": "secret-key-123" },
    body: { error: { message: "Incorrect API key provided: secret-key-123" } },
  }));

  const { everything } = await run(provider.baseUrl);

  expect(everything).toContain("Incorrect API key provided");
  expect(everything).not.toContain("secret-key-123");
});

test("the note states the limits the provider reported", async () => {
  const provider = await standInProvider(() => {
    const reply = answer("Fix login timeout");
    return { ...reply, headers: { "x-ratelimit-limit-requests": "300" } };
  });

  const { note } = await run(provider.baseUrl);

  expect(note).toContain("`x-ratelimit-limit-requests`: 300");
});

test.each([
  ["Yes", "yes", "1 of 1 grading answers right"],
  ["**No.** It only lists files.", "yes", "0 of 1 grading answers right"],
  ["I am not sure", "no", "0 of 1 grading answers right"],
] as const)(
  "grading reply %j where %s is right gives %j",
  async (reply, expected, summary) => {
    const provider = await standInProvider(() => answer(reply));

    const { note } = await run(provider.baseUrl, { expected });

    expect(note).toContain(summary);
  },
);

test("the note adds up the quota that the calls used", async () => {
  const provider = await standInProvider((call) => ({
    ...answer("Fix login timeout"),
    headers: { "cf-ai-neurons": call === 1 ? "1.25" : "0.50" },
  }));

  const { note } = await run(provider.baseUrl, { calls: 2 });

  expect(note).toContain("Cloudflare Neurons used: 1.75");
});

test.each([
  ["seconds", { "retry-after": "3600" }],
  ["a date", { "retry-after": new Date(Date.now() + 3_600_000).toUTCString() }],
  ["milliseconds", { "retry-after-ms": "3600000" }],
])(
  "does not retry early when asked for a long wait in %s",
  async (_, headers) => {
    const provider = await standInProvider(() => ({
      status: 429,
      headers,
      body: { error: { message: "Daily quota used" } },
    }));

    const { results } = await run(provider.baseUrl);

    expect(provider.received).toHaveLength(1);
    expect(results.calls[0]).toMatchObject({
      outcome: "failed",
      status: 429,
      limits: headers,
    });
  },
);

test("never shows the key when it is returned as the model name or finish reason", async () => {
  const provider = await standInProvider(() => {
    const { body } = answer("Fix login", "model-secret-key-123") as {
      body: { choices: object[] };
    };
    return {
      body: {
        ...body,
        choices: [{ ...body.choices[0], finish_reason: "secret-key-123" }],
      },
    };
  });

  const { everything, results } = await run(provider.baseUrl);

  expect(results.calls[0].outcome).toBe("answered");
  expect(everything).not.toContain("secret-key-123");
});

test("treats an error sent with status 200 as the error it describes", async () => {
  const provider = await standInProvider((call) =>
    call === 1
      ? {
          headers: { "retry-after-ms": "1" },
          body: { error: { code: 429, message: "Slow down" } },
        }
      : answer("Fix login timeout"),
  );

  const { results } = await run(provider.baseUrl);

  expect(results.calls[0]).toMatchObject({
    outcome: "answered",
    answer: { attempts: 2 },
  });
});

test("hides a key it was never given, such as one added in transit", async () => {
  const injected = "sk-or-v1-0123456789abcdef0123456789abcdef";
  const provider = await standInProvider(() => ({
    status: 401,
    body: { error: { message: `Incorrect API key provided: ${injected}` } },
  }));

  const { everything } = await run(provider.baseUrl);

  expect(everything).toContain("Incorrect API key provided");
  expect(everything).not.toContain(injected);
});

test("a short placeholder key does not alter answers", async () => {
  const provider = await standInProvider(() => answer("Fix max index"));

  const { results } = await run(provider.baseUrl, {
    env: { STANDIN_KEY: "x" },
  });

  expect(results.calls[0].answer.text).toBe("Fix max index");
});

test("records why the answer ended and when no model name was returned", async () => {
  const provider = await standInProvider(() => {
    const { body } = answer("Fix login") as { body: Record<string, unknown> };
    const { model: _, ...withoutModel } = body;
    return {
      body: {
        ...withoutModel,
        choices: [
          {
            index: 0,
            finish_reason: "length",
            message: { role: "assistant", content: "Fix login" },
          },
        ],
      },
    };
  });

  const { results, note } = await run(provider.baseUrl);

  expect(results.calls[0].answer).toMatchObject({
    model: null,
    finishReason: "length",
  });
  expect(note).toContain("1 answer cut off by the token limit");
});

test("keeps a provider's earlier results when a later run skips it", async () => {
  const provider = await standInProvider(() => answer("Fix login timeout"));
  const first = await run(provider.baseUrl);

  const second = await run(provider.baseUrl, { env: {}, outDir: first.outDir });

  expect(second.results.calls).toEqual(first.results.calls);
  expect(second.note).toContain("Fix login timeout");
});

test.each([
  [200, "Usable: yes, every call was answered"],
  [400, "Usable: not shown, because 1 of 1 calls failed"],
])("with status %i the note says %j", async (status, summary) => {
  const provider = await standInProvider(() => ({
    ...answer("Fix login timeout"),
    status,
  }));

  const { note } = await run(provider.baseUrl);

  expect(note).toContain(summary);
});

test("includes the detail that a router passes on from the provider behind it", async () => {
  const provider = await standInProvider(() => ({
    status: 400,
    body: {
      error: {
        message: "Provider returned error",
        metadata: { raw: "Model is busy upstream" },
      },
    },
  }));

  const { results } = await run(provider.baseUrl);

  expect(results.calls[0].reason).toContain("Provider returned error");
  expect(results.calls[0].reason).toContain("Model is busy upstream");
});
