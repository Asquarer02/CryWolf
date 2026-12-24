import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The GitHub client picks its proxy when it loads, before it knows that
    // the stand-in for GitHub is on this machine.
    env: { https_proxy: "", HTTPS_PROXY: "" },
  },
});
