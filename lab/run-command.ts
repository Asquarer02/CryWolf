/**
 * Runs a lab command. The exit code is 1 when it throws, or when it returns
 * false because it has not finished.
 */
export async function runCommand(
  command: () => Promise<unknown>,
): Promise<void> {
  try {
    if ((await command()) === false) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

/** Where Cloudflare's models are, and the key. The key is empty if either variable is missing. */
export function cloudflare(): { baseUrl: string; apiKey: string } {
  const { CLOUDFLARE_API_KEY = "", CLOUDFLARE_ACCOUNT_ID = "" } = process.env;
  return {
    baseUrl: `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/v1`,
    apiKey: CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_KEY,
  };
}
