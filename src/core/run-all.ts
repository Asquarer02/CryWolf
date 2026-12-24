/** Few enough for free plans, and saves most of the waiting. */
const CALLS_AT_ONCE = 4;

/** Runs tasks that call models, a few at a time, starting them in order. */
export async function runAll(tasks: (() => Promise<void>)[]): Promise<void> {
  const queue = tasks.values();
  await Promise.all(
    Array.from({ length: CALLS_AT_ONCE }, async () => {
      for (const task of queue) await task();
    }),
  );
}
