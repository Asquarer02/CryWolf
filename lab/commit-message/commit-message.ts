import { join } from "node:path";
import { readText } from "../../src/commands/read-text.ts";
import { fillIn } from "../../src/core/answers.ts";
import {
  ConfigError,
  type Environment,
  modelAddress,
  parseConfig,
} from "../../src/core/config.ts";
import { createModelClient } from "../../src/core/model-client.ts";

const CONFIG = "crywolf.yml";

export interface DraftOptions {
  /** The top of the repo, where `crywolf.yml` is. */
  folder: string;
  /** What `git diff` prints. */
  change: string;
  apiKey: string;
  env: Environment;
}

/** Writes a commit message with the prompt and the model that CryWolf guards. */
export async function draftMessage({
  folder,
  change,
  apiKey,
  env,
}: DraftOptions): Promise<string> {
  if (change.trim() === "") {
    throw new ConfigError(
      "Nothing is staged, apart from any built files. Run git add first.",
    );
  }
  const { prompt, model } = parseConfig(
    await readText(join(folder, CONFIG)),
    CONFIG,
  );
  const client = createModelClient({
    baseUrl: modelAddress(model, "model", CONFIG, env),
    apiKey,
    model: model.name,
    extraBody: model.extra_body,
  });
  const filled = fillIn(await readText(join(folder, prompt)), change);
  const { text } = await client.ask(filled, { maxTokens: model.max_tokens });
  return text.trim();
}
