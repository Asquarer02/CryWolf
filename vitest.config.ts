import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The simulations pass the default 5 seconds on a busy machine.
    testTimeout: 20_000,
    // The GitHub client picks its proxy when it loads, before it knows that
    // the stand-in for GitHub is on this machine.
    env: { https_proxy: "", HTTPS_PROXY: "" },
  },
});
