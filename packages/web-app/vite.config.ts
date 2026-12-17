import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

// The worker serves the build from /_palm/app/, with hashed file names it can
// cache forever. scripts/embed.mjs turns the build into a module the worker
// imports, so deployments ship it without an assets binding.
export default defineConfig({
  base: "/_palm/app/",
  plugins: [svelte()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    target: "es2022",
    assetsDir: "",
    modulePreload: { polyfill: false },
  },
  server: {
    // `pnpm dev` here proxies palm's APIs to a local `wrangler dev`.
    proxy: Object.fromEntries(["/api", "/oauth", "/pictrs", "/proxy", "/palm", "/static", "/lazy-static"].map((p) => [p, "http://localhost:8787"])),
  },
});
