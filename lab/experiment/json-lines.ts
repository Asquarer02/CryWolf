import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  truncateSync,
} from "node:fs";
import { dirname } from "node:path";

/** A file with one JSON value on each line, which only ever grows. */
export class JsonLines {
  readonly path: string;
  /** Where the last whole line ends, if a crash left half a line after it. */
  #cutAt: number | undefined;

  constructor(path: string) {
    this.path = path;
  }

  /** Every whole line. Without a file there are none. */
  read(): unknown[] {
    if (!existsSync(this.path)) return [];
    const content = readFileSync(this.path, "utf8");
    const whole = content.slice(0, content.lastIndexOf("\n") + 1);
    if (whole !== content) this.#cutAt = Buffer.byteLength(whole);
    return whole
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => JSON.parse(line));
  }

  add(value: unknown): void {
    mkdirSync(dirname(this.path), { recursive: true });
    if (this.#cutAt !== undefined) truncateSync(this.path, this.#cutAt);
    this.#cutAt = undefined;
    appendFileSync(this.path, `${JSON.stringify(value)}\n`);
  }
}
