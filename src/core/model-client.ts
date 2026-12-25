import OpenAI from "openai";

export interface ModelSettings {
  /** Any OpenAI-compatible address, up to but not including `/chat/completions`. */
  baseUrl: string;
  apiKey: string;
  /** The model name the provider expects. */
  model: string;
  /** Added to every request as it is, for settings that only some models have. */
  extraBody?: Record<string, unknown> | undefined;
}

export interface AskOptions {
  maxTokens?: number | undefined;
  /** The most requests to send, counting retries. 5 by default. */
  maxAttempts?: number;
}

export interface ModelAnswer {
  text: string;
  /** The model name the provider returned, which can differ from the one requested. Null if it returned none. */
  model: string | null;
  /** Null when the provider did not report usage. */
  tokens: { input: number; output: number } | null;
  /** Time taken by the attempt that answered, without earlier attempts or waits. */
  responseTimeMs: number;
  /** Why the model stopped. "length" means the answer was cut off. */
  finishReason: string | null;
  attempts: number;
  /** Response headers that describe the provider's limits and the quota used. */
  limits: Record<string, string>;
}

export interface ModelClient {
  /** Rejects with a `ModelCallError` when no usable answer arrives, even after retries. */
  ask(prompt: string, options?: AskOptions): Promise<ModelAnswer>;
}

/** A call that produced no answer. It must never be counted as a failed answer. */
export class ModelCallError extends Error {
  override name = "ModelCallError";
  readonly status: number | undefined;
  readonly attempts: number;
  readonly limits: Record<string, string>;

  constructor(
    message: string,
    details: {
      status?: number | undefined;
      attempts: number;
      limits: Record<string, string>;
    },
  ) {
    super(message);
    this.status = details.status;
    this.attempts = details.attempts;
    this.limits = details.limits;
  }
}

/** The model replied, but with nothing that can be used. Asking again can help. */
export class UnusableReplyError extends ModelCallError {}

/**
 * Repeats a call for as long as its reply is unusable, up to `tries` times in
 * all. Retries for other reasons count too, so that the two can't multiply.
 */
export async function askUntilUsable<T>(
  call: (limit: { maxAttempts: number }) => Promise<T>,
  tries = 3,
): Promise<T> {
  let attempts = 0;
  for (let tried = 1; ; tried += 1) {
    try {
      return await call({ maxAttempts: MAX_ATTEMPTS - attempts });
    } catch (error) {
      if (!(error instanceof UnusableReplyError)) throw error;
      attempts += error.attempts;
      if (tried >= tries || attempts >= MAX_ATTEMPTS) throw error;
    }
  }
}

/** The most requests that one call can take. */
const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 60_000;
/** The SDK ignores longer waits and retries early, so those calls fail at once instead. */
const LONGEST_WAIT_MS = 60_000;
const LIMIT_HEADER = /rate-?limit|retry-after|neuron/i;
/** Long enough to be a key or an account id. */
const KEY_LIKE = /[\w-]{32,}/g;
const HIDDEN = "[key hidden]";

/** The one client for every model provider. */
export function createModelClient(settings: ModelSettings): ModelClient {
  const client = new OpenAI({
    apiKey: settings.apiKey,
    baseURL: settings.baseUrl,
    timeout: TIMEOUT_MS,
  });
  // A very short key is a placeholder, and hiding it would alter ordinary words.
  const hideOwnKey = (text: string) =>
    settings.apiKey.length >= 8
      ? text.replaceAll(settings.apiKey, HIDDEN)
      : text;
  // The real key can also be added in transit, where this client never sees it.
  const hideAnyKey = (text: string) =>
    hideOwnKey(text).replace(KEY_LIKE, HIDDEN);

  return {
    async ask(prompt, options = {}) {
      let attempts = 0;
      let responseTimeMs = 0;
      const limits: Record<string, string> = {};

      const measuredFetch: typeof fetch = async (url, init) => {
        attempts += 1;
        const startedAt = performance.now();
        const response = await fetch(url, init);
        const body = await response.text();
        responseTimeMs = Math.round(performance.now() - startedAt);
        for (const [name, value] of response.headers) {
          if (LIMIT_HEADER.test(name)) limits[name] = hideAnyKey(value);
        }
        return correctForRetries(response, body);
      };

      try {
        const completion = await client
          .withOptions({
            fetch: measuredFetch,
            maxRetries: (options.maxAttempts ?? MAX_ATTEMPTS) - 1,
          })
          .chat.completions.create({
            ...settings.extraBody,
            model: settings.model,
            messages: [{ role: "user", content: prompt }],
            ...(options.maxTokens !== undefined && {
              max_tokens: options.maxTokens,
            }),
          });
        const choice = completion.choices?.[0];
        const text = choice?.message?.content ?? "";
        const finishReason = choice?.finish_reason ?? null;
        if (text.trim() === "") {
          throw new UnusableReplyError(
            hideAnyKey(
              `The model gave an empty answer (finish reason: ${finishReason ?? "unknown"})`,
            ),
            { attempts, limits },
          );
        }
        return {
          text: hideOwnKey(text),
          model: completion.model ? hideOwnKey(completion.model) : null,
          tokens: readTokens(completion.usage),
          responseTimeMs,
          finishReason: finishReason && hideOwnKey(finishReason),
          attempts,
          limits,
        };
      } catch (error) {
        if (error instanceof UnusableReplyError) throw error;
        // The original error is dropped on purpose: it can hold the request headers and the key.
        throw new ModelCallError(hideAnyKey(describeError(error)), {
          status: error instanceof OpenAI.APIError ? error.status : undefined,
          attempts,
          limits,
        });
      }
    },
  };
}

/** Null unless both counts are there. Not every compatible provider sends them. */
function readTokens(
  usage: Partial<OpenAI.CompletionUsage> | null | undefined,
): ModelAnswer["tokens"] {
  const { prompt_tokens: input, completion_tokens: output } = usage ?? {};
  return typeof input === "number" && typeof output === "number"
    ? { input, output }
    : null;
}

/** OpenRouter puts the reason from the provider behind it in `metadata.raw`. */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const body = error instanceof OpenAI.APIError ? error.error : undefined;
  const detail = (body as { metadata?: { raw?: unknown } } | undefined)
    ?.metadata?.raw;
  return typeof detail === "string"
    ? `${error.message}: ${detail}`
    : error.message;
}

/** Adjusts a response so that the SDK's own retries do the right thing with it. */
function correctForRetries(response: Response, body: string): Response {
  const headers = new Headers(response.headers);
  if (requestedWaitMs(headers) > LONGEST_WAIT_MS) {
    headers.set("x-should-retry", "false");
  }
  const status = response.ok
    ? (statusOfErrorBody(body) ?? response.status)
    : response.status;
  return new Response(body, { status, headers });
}

/** Reads the same headers as the SDK: milliseconds, seconds or a date. */
function requestedWaitMs(headers: Headers): number {
  const milliseconds = Number.parseFloat(headers.get("retry-after-ms") ?? "");
  if (!Number.isNaN(milliseconds)) return milliseconds;
  const after = headers.get("retry-after") ?? "";
  const seconds = Number.parseFloat(after);
  if (!Number.isNaN(seconds)) return seconds * 1000;
  const date = Date.parse(after);
  return Number.isNaN(date) ? 0 : date - Date.now();
}

/**
 * Some providers send errors with status 200. Returns the status that the body
 * describes. A body that can't be read is a gateway error, which is retried.
 */
function statusOfErrorBody(body: string): number | undefined {
  try {
    const { error } = JSON.parse(body);
    if (!error) return undefined;
    const code = Number(error.code);
    return code >= 400 && code <= 599 ? code : 502;
  } catch {
    return 502;
  }
}
