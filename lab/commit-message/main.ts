import { execFileSync } from "node:child_process";
import { draftMessage } from "./commit-message.ts";

const { CLOUDFLARE_API_KEY = "" } = process.env;

async function main(): Promise<void> {
  if (!CLOUDFLARE_API_KEY) throw new Error("CLOUDFLARE_API_KEY is not set");
  // The built files would drown out the change itself.
  const change = execFileSync(
    "git",
    ["diff", "--cached", "--", ".", ":!dist", ":!*package-lock.json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  console.log(
    await draftMessage({
      folder: ".",
      change,
      apiKey: CLOUDFLARE_API_KEY,
      env: process.env,
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
