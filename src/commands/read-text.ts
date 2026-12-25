import { readFile } from "node:fs/promises";
import { ConfigError } from "../core/config.ts";

/** Reads a file that the user named. */
export async function readText(file: string): Promise<string> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new ConfigError(`${file}: can't be read (${code})`);
  }
}
