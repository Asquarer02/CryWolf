import { createHash } from "node:crypto";

/**
 * Shuffles items into an order that looks random but is always the same,
 * whatever order they arrive in. Each item needs a different key.
 */
export function inFixedOrder<T>(items: T[], key: (item: T) => string): T[] {
  return items
    .map((item) => ({
      item,
      position: createHash("sha256")
        .update(`crywolf:${key(item)}`)
        .digest("hex"),
    }))
    .sort((a, b) => (a.position < b.position ? -1 : 1))
    .map(({ item }) => item);
}
