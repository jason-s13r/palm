import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { experimental_readRawConfig } from "wrangler";
import { defineConfig } from "vitest/config";

// Tests run inside the Workers runtime, against the staging entry point and
// its wrangler.jsonc, with the staging hosts overridden to test values.
//
// The media binding is left out: Miniflare can't emulate it, so with it the
// plugin opens a remote session to Cloudflare, which needs an API token and
// fails in CI. palm treats the binding as optional, so tests run as a
// deployment without it.
const { rawConfig } = experimental_readRawConfig({ config: "./wrangler.jsonc" });
const { media: _media, $schema: _schema, ...testConfig } = rawConfig as typeof rawConfig & { $schema?: string };
const testConfigPath = resolve(".wrangler/vitest/wrangler.json");
mkdirSync(resolve(".wrangler/vitest"), { recursive: true });
writeFileSync(testConfigPath, JSON.stringify({ ...testConfig, main: resolve(testConfig.main ?? "staging/index.ts") }, null, 2));

export default defineConfig({
  // The first request in each test file loads Fedify into a fresh isolate,
  // which can take a few seconds on a cold CI runner.
  test: { testTimeout: 20_000 },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: testConfigPath },
      miniflare: {
        bindings: {
          STAGING_DOMAIN: "palm.test",
          STAGING_LEMMY_HOST: "lemmy.palm.test",
          STAGING_MASTODON_HOST: "mastodon.palm.test",
          STAGING_BROWSER_REDIRECT: "https://site.example",
          // PeerTube's remote runners, on for the runner tests.
          PEERTUBE_RUNNER_TOKEN: "test-runner-registration-token",
          // Pings (and looks for jobs) every second, so the socket test is quick.
          PEERTUBE_RUNNER_PING_SECONDS: "1",
        },
      },
    }),
  ],
});
