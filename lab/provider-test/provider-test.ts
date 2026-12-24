import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  createModelClient,
  type ModelAnswer,
  ModelCallError,
} from "../../src/core/model-client.ts";
import { writeNote } from "./note.ts";

type Env = Record<string, string | undefined>;

export interface PlannedCall {
  id: string;
  model: string;
  prompt: string;
  maxTokens: number;
  /** For grading calls, the answer a careful reader would give. */
  expected?: "yes" | "no";
}

export interface Provider {
  name: string;
  /** The environment variable that holds the key. */
  keyVariable: string;
  /** Other environment variables the address needs. */
  otherVariables?: string[];
  baseUrl: (env: Env) => string;
  calls: PlannedCall[];
}

export type CallResult = {
  provider: string;
  id: string;
  askedAt: string;
  requestedModel: string;
  prompt: string;
  expected?: "yes" | "no";
} & (
  | { outcome: "answered"; answer: ModelAnswer }
  | {
      outcome: "failed";
      reason: string;
      status?: number | undefined;
      attempts: number;
      limits: Record<string, string>;
    }
);

export interface TestResults {
  skipped: { provider: string; reason: string }[];
  calls: CallResult[];
}

export interface ProviderTestOptions {
  env: Env;
  providers: Provider[];
  outDir: string;
  log: (line: string) => void;
}

/**
 * Makes every planned call once. A skipped provider keeps its earlier results.
 * Then saves the raw results and a note built only from them.
 */
export async function runProviderTest({
  env,
  providers,
  outDir,
  log,
}: ProviderTestOptions) {
  const earlier = await readEarlierCalls(outDir);
  const results: TestResults = { skipped: [], calls: [] };

  for (const provider of providers) {
    const missing = [
      provider.keyVariable,
      ...(provider.otherVariables ?? []),
    ].filter((variable) => !env[variable]);
    if (missing.length > 0) {
      const reason = `${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set`;
      const kept = earlier.filter((call) => call.provider === provider.name);
      if (kept.length > 0) {
        results.calls.push(...kept);
        log(`${provider.name}: kept earlier results, because ${reason}`);
      } else {
        results.skipped.push({ provider: provider.name, reason });
        log(`${provider.name}: skipped, because ${reason}`);
      }
      continue;
    }
    for (const call of provider.calls) {
      const result = await makeCall(provider, call, env);
      results.calls.push(result);
      log(
        result.outcome === "answered"
          ? `${provider.name} ${call.id}: answered in ${result.answer.responseTimeMs} ms`
          : `${provider.name} ${call.id}: failed, ${result.reason}`,
      );
    }
  }

  await mkdir(outDir, { recursive: true });
  await writeFile(
    join(outDir, "results.json"),
    `${JSON.stringify(results, null, 2)}\n`,
  );
  await writeFile(join(outDir, "note.md"), writeNote(results));
  return results;
}

async function makeCall(
  provider: Provider,
  call: PlannedCall,
  env: Env,
): Promise<CallResult> {
  const planned = {
    provider: provider.name,
    id: call.id,
    askedAt: new Date().toISOString(),
    requestedModel: call.model,
    prompt: call.prompt,
    ...(call.expected && { expected: call.expected }),
  };
  const client = createModelClient({
    baseUrl: provider.baseUrl(env),
    apiKey: env[provider.keyVariable] ?? "",
    model: call.model,
  });
  try {
    const answer = await client.ask(call.prompt, { maxTokens: call.maxTokens });
    return { ...planned, outcome: "answered", answer };
  } catch (error) {
    if (!(error instanceof ModelCallError)) throw error;
    const { message: reason, status, attempts, limits } = error;
    return { ...planned, outcome: "failed", reason, status, attempts, limits };
  }
}

async function readEarlierCalls(outDir: string): Promise<CallResult[]> {
  try {
    const saved = await readFile(join(outDir, "results.json"), "utf8");
    return (JSON.parse(saved) as TestResults).calls;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
