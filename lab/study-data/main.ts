import { prepareStudyData } from "./prepare.ts";

prepareStudyData(process.argv.slice(2), { fetch, log: console.log }).catch(
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
