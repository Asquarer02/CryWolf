import { printEarlyStopping } from "./early-stopping.ts";

await printEarlyStopping({ trials: 200, log: console.log });
