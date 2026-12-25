import { runCommand } from "../run-command.ts";
import { prepareStudyData } from "./prepare.ts";

runCommand(() =>
  prepareStudyData(process.argv.slice(2), { fetch, log: console.log }),
);
