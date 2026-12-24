import { onTestFinished, vi } from "vitest";

/**
 * Makes every wait 300 times shorter until the test ends, so that retries and
 * timeouts don't slow the tests down. Returns the waits asked for, in
 * milliseconds.
 */
export function shortenWaits(): number[] {
  const realSetTimeout = setTimeout;
  const waits: number[] = [];
  vi.stubGlobal(
    "setTimeout",
    (done: (...args: unknown[]) => void, wait = 0, ...args: unknown[]) => {
      waits.push(wait);
      return realSetTimeout(done, wait / 300, ...args);
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return waits;
}
