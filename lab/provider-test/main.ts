import { PROVIDERS } from "./planned-calls.ts";
import { runProviderTest } from "./provider-test.ts";

const results = await runProviderTest({
  env: process.env,
  providers: PROVIDERS,
  outDir: "lab/provider-test",
  log: console.log,
});
if (!results.calls.some((call) => call.outcome === "answered"))
  process.exitCode = 1;
