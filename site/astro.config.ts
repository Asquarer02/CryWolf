import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://asquarer02.github.io",
  base: "/CryWolf",
  trailingSlash: "always",
  vite: {
    // The calculator and the results use code and data from the rest of the repo.
    server: { fs: { allow: [".."] } },
  },
});
