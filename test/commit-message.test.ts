import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { draftMessage } from "../lab/commit-message/commit-message.ts";
import { answer, standInProvider } from "./stand-in-provider.ts";

/** Drafts a message with a stand-in model, in a folder of its own. */
async function draft(change: string) {
  const provider = await standInProvider(() => answer("  Fix the total\n"));
  const folder = await mkdtemp(join(tmpdir(), "commit-message-"));
  await writeFile(
    join(folder, "crywolf.yml"),
    `
prompt: prompt.md
cases: cases.yml
model: { base_url: "${provider.baseUrl.replace("/v1", "")}/\${ACCOUNT}", name: writer, max_tokens: 200 }
`,
  );
  await writeFile(join(folder, "prompt.md"), "Describe this:\n{{input}}\nEnd");
  const message = draftMessage({
    folder,
    change,
    apiKey: "key-1",
    env: { ACCOUNT: "v1" },
  });
  return { message, received: provider.received };
}

test("asks with the prompt and model that CryWolf guards", async () => {
  const { message, received } = await draft("-a - b\n+a + b");
  expect(await message).toBe("Fix the total");
  expect(received).toHaveLength(1);
  expect(received[0]).toMatchObject({
    url: "/v1/chat/completions",
    authorization: "Bearer key-1",
    body: {
      model: "writer",
      messages: [{ content: "Describe this:\n-a - b\n+a + b\nEnd" }],
    },
  });
});

test("makes no call when nothing is staged", async () => {
  const { message, received } = await draft("\n");
  await expect(message).rejects.toThrow("Nothing is staged");
  expect(received).toHaveLength(0);
});
