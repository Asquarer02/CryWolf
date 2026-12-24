import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach } from "vitest";

export type Reply = {
  status?: number;
  headers?: Record<string, string>;
  body: unknown;
};
export type Received = {
  url: string;
  authorization: string | undefined;
  body: { model: string; messages: { content: string }[] };
};

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A stand-in provider: a real HTTP server that speaks the OpenAI chat format. */
export async function standInProvider(
  reply: (call: number, received: Received) => Reply,
) {
  const received: Received[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const call: Received = {
      url: request.url ?? "",
      authorization: request.headers.authorization,
      body: JSON.parse(raw),
    };
    received.push(call);
    const { status = 200, headers = {}, body } = reply(received.length, call);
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

export function answer(text: string, model = "writer-2026-01"): Reply {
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
