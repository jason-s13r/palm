import { createApp, createToken } from "@palm/db";
import { describe, expect, it } from "vitest";
import { createAccount, createCommunity, db, json, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
const BROWSER = { headers: { accept: "text/html,application/xhtml+xml" }, redirect: "manual" as const };
const SIGNED_IN = { headers: { accept: "text/html", cookie: "theme=x; palm_web=1" }, redirect: "manual" as const };

describe("The web app", () => {
  it("serves its built files, the hashed ones for good", async () => {
    const shell = await (await worker.fetch(`${SITE}/local`, BROWSER)).text();
    const script = /<script type="module"[^>]*src="(\/_palm\/app\/[^"]+\.js)"/.exec(shell)?.[1];
    expect(script).toBeTruthy();
    const js = await worker.fetch(`${SITE}${script}`);
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    expect(js.headers.get("cache-control")).toContain("immutable");

    const about = await worker.fetch(`${SITE}/_palm/app/about.json`);
    expect(about.status).toBe(200);
    const body = await about.json<{ release: { version: string; packages: { name: string }[] }; libraries: { name: string; license: string }[] }>();
    expect(body.release.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(body.release.packages[0]?.name).toBe("palm");
    expect(body.libraries.find((l) => l.name === "@fedify/fedify")?.license).toBe("MIT");

    expect((await worker.fetch(`${SITE}/_palm/app/nope.js`)).status).toBe(404);
  });

  it("answers its own pages with the app, and the app's sign-in pages too", async () => {
    for (const path of ["/local", "/forums", "/explore", "/me", "/communities", "/@someone/followers", "/resolve", "/servers/lemmy.nz", "/servers/lemmy.nz/about", "/creator", "/peertube-servers", "/lists", "/blocks", "/votes", "/admin", "/settings/profile", "/settings/preferences", "/auth/edit", "/login/callback", "/about"]) {
      const res = await worker.fetch(`${SITE}${path}`, BROWSER);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-security-policy"), path).toContain("script-src 'self'");
      expect(await res.text(), path).toContain("/_palm/app/");
    }
  });

  it("puts itself on the plain pages for signed-out browsers, and takes them over once signed in", async () => {
    await createAccount("wren", "pw-pw-pw");
    await createCommunity("birds");

    const plain = await worker.fetch(`${SITE}/@wren`, BROWSER);
    expect(plain.status).toBe(200);
    const page = await plain.text();
    // The plain page is still there, for crawlers and previews...
    expect(page).toContain('<meta property="og:title"');
    // ...with the app's tags in its head.
    expect(page).toMatch(/<script type="module"[^>]*\/_palm\/app\/.*<\/head>/s);
    expect(plain.headers.get("content-security-policy")).toContain("script-src 'self'");

    const app = await worker.fetch(`${SITE}/@wren`, SIGNED_IN);
    expect(await app.text()).not.toContain('<meta property="og:title"');

    const community = await worker.fetch(`${SITE}/c/birds`, SIGNED_IN);
    expect(await community.text()).toContain("/_palm/app/");

    // ActivityPub clients still get the actor.
    const actor = await worker.fetch(`${SITE}/c/birds`, { headers: { accept: "application/activity+json", cookie: "palm_web=1" } });
    expect(actor.headers.get("content-type")).toContain("json");
  });
});

describe("One sign-in for every API", () => {
  it("lets a Mastodon OAuth token use the Lemmy API", async () => {
    const id = await createAccount("finch", "pw-pw-pw");
    const token = await mastodonToken(id);
    const site = await (await worker.fetch(`${SITE}/api/v3/site`, { headers: { authorization: `Bearer ${token}` } })).json<{ my_user?: { local_user_view: { person: { name: string } } } }>();
    expect(site.my_user?.local_user_view.person.name).toBe("finch");

    // A PeerTube refresh token isn't an access token anywhere.
    const app = await createApp(db, { name: "PeerTube", website: null, redirectUris: ["urn:ietf:wg:oauth:2.0:oob"], scopes: "peertube" });
    const refresh = (await createToken(db, { appId: app.id, accountId: id, scopes: "peertube-refresh" })).token;
    const anon = await (await worker.fetch(`${SITE}/api/v3/site`, { headers: { authorization: `Bearer ${refresh}` } })).json<{ my_user?: unknown }>();
    expect(anon.my_user).toBeUndefined();

    // Logging out from the Lemmy API doesn't revoke the OAuth token.
    await worker.fetch(`${SITE}/api/v3/user/logout`, { ...json({}), headers: { "content-type": "application/json", authorization: `Bearer ${token}` } });
    const still = await (await worker.fetch(`${SITE}/api/v3/site`, { headers: { authorization: `Bearer ${token}` } })).json<{ my_user?: unknown }>();
    expect(still.my_user).toBeDefined();
  });
});

describe("Push in the web app", () => {
  it("serves the service worker from the root and a manifest for the Home Screen", async () => {
    const sw = await worker.fetch("https://palm.test/sw.js");
    expect(sw.status).toBe(200);
    expect(sw.headers.get("service-worker-allowed")).toBe("/");
    expect(await sw.text()).toContain("showNotification");
    const manifest = await (await worker.fetch("https://palm.test/manifest.webmanifest")).json<{ display: string; start_url: string }>();
    expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
  });
});
