import { setTimeout } from "node:timers/promises";
import { localServer } from "./local-server.ts";

export type Reply = {
  status?: number;
  headers?: Record<string, string>;
  /** Sent as JSON, unless it is a string. */
  body: unknown;
  /** How long the provider takes to reply. */
  delayMs?: number;
  /** Leaves the caller waiting, or hangs up, instead of replying. */
  instead?: "silence" | "hang up";
};
export type Received = {
  url: string;
  authorization: string | undefined;
  body: { model: string; messages: { content: string }[] };
};

/** A stand-in provider: a real HTTP server that speaks the OpenAI chat format. */
export async function standInProvider(
  reply: (call: number, received: Received) => Reply,
) {
  const received: Received[] = [];
  const origin = await localServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const call: Received = {
      url: request.url ?? "",
      authorization: request.headers.authorization,
      body: JSON.parse(raw),
    };
    received.push(call);
    const {
      status = 200,
      headers = {},
      body,
      delayMs = 0,
      instead,
    } = reply(received.length, call);
    if (delayMs > 0) await setTimeout(delayMs);
    if (instead === "silence") return;
    if (instead === "hang up") {
      request.socket.destroy();
      return;
    }
    response.writeHead(status, {
      "content-type": "application/json",
      ...headers,
    });
    response.end(typeof body === "string" ? body : JSON.stringify(body));
  });
  return { baseUrl: `${origin}/v1`, received };
}

export function answer(
  text: string,
  model = "writer-2026-01",
  usage: object | null = {
    prompt_tokens: 120,
    completion_tokens: 15,
    total_tokens: 135,
  },
): Reply {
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
      usage,
    },
  };
}
