import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse } from "csv-parse/sync";
import {
  download,
  type Outside,
  refuseInsideRepository,
  save,
} from "../study-data/prepare.ts";

const MODELS = {
  "gpt-4-0613": "GPT-4",
  "QwQ-32B": "QwQ 32B",
  "Llama-3.3-70B-Instruct": "Llama 3.3 70B",
  "Qwen2.5-72B-Instruct": "Qwen 2.5 72B",
};
const PROMPTS = {
  "Zero-shot": "zero-shot",
  CoT: "chain of thought",
  "Few-shot": "few-shot",
  "Few-shot+CoT": "few-shot and chain of thought",
};

/** One of the study's own AI graders, which scored developer messages only. */
export interface StudyGrader {
  name: string;
  /** By commit hash, from 0 to 4. Each score is the average of three gradings. */
  scores: Map<string, { saysWhat: number; explainsWhy: number }>;
}

/**
 * Reads the study's graders that, like ours, answered both questions in one
 * call. Keeps a copy in the study folder, and downloads what is missing.
 */
export async function readStudyGraders(
  studyData: string,
  outside: Pick<Outside, "fetch">,
): Promise<StudyGrader[]> {
  const folder = join(studyData, "study-graders");
  refuseInsideRepository(folder);
  mkdirSync(folder, { recursive: true });

  const graders: StudyGrader[] = [];
  for (const [model, modelName] of Object.entries(MODELS)) {
    for (const [prompt, promptName] of Object.entries(PROMPTS)) {
      const path = `RQs/RQ1/results/${model}:${prompt}+unified.csv`;
      // Windows doesn't allow a colon in a file name.
      const file = join(folder, basename(path).replace(":", "_"));
      const isLocal = existsSync(file);
      const content = isLocal
        ? readFileSync(file)
        : await download(path, folder, outside);
      const scores = readScores(basename(file), content);
      if (!isLocal) save(file, content);
      graders.push({ name: `${modelName}, ${promptName}`, scores });
    }
  }
  return graders;
}

function readScores(name: string, content: Buffer): StudyGrader["scores"] {
  const rows: Record<string, string>[] = parse(content, {
    bom: true,
    columns: true,
  });
  const score = (row: Record<string, string>, column: string) => {
    const value = Number.parseFloat(row[column] ?? "");
    if (!(value >= 0 && value <= 4)) {
      throw new Error(`${name} has no usable ${column} for ${row.hash}.`);
    }
    return value;
  };
  // The study's files spell "averaged" this way.
  return new Map(
    rows.map((row) => [
      row.hash ?? "",
      {
        saysWhat: score(row, "aveaged_what"),
        explainsWhy: score(row, "aveaged_why"),
      },
    ]),
  );
}
