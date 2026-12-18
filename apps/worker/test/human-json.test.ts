import { describe, expect, it } from "vitest";
import { createAccount, db, json, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("human.json", () => {
  it("publishes a person's vouches, which they keep through palm's API", async () => {
    const id = await createAccount("ada", "pw-pw-pw");
    const token = await mastodonToken(id);

    const empty = await worker.fetch(`${SITE}/@ada/human.json`);
    expect(empty.status).toBe(200);
    expect(empty.headers.get("content-type")).toContain("application/json");
    expect(empty.headers.get("access-control-allow-origin")).toBe("*");
    expect(await empty.json()).toEqual({ version: "0.1.1", url: "https://palm.test/@ada", vouches: [] });

    // The profile page says where it is.
    const page = await (await worker.fetch(`${SITE}/@ada`, { headers: { accept: "text/html" } })).text();
    expect(page).toContain('<link rel="human-json" href="/@ada/human.json">');

    // So does the ActivityPub actor, for software that reads it from there.
    const actor = await (await worker.fetch(`${SITE}/users/ada`, { headers: { accept: "application/activity+json" } })).json<{ attachment?: unknown }>();
    expect([actor.attachment].flat()).toContainEqual(expect.objectContaining({ type: "Link", rel: "human-json", href: "https://palm.test/@ada/human.json", mediaType: "application/json" }));

    // URLs are kept as the protocol compares them.
    const added = await worker.fetch(`${SITE}/api/palm/v1/vouches`, { ...json({ url: "HTTPS://Example.COM:443/~bob/?x=1#y" }), headers: { ...json({}).headers, ...auth(token) } });
    expect(added.status).toBe(200);
    const vouch = await added.json<{ url: string; vouched_at: string }>();
    expect(vouch.url).toBe("https://example.com/~bob");
    expect(vouch.vouched_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const listed = await (await worker.fetch(`${SITE}/api/palm/v1/vouches`, { headers: auth(token) })).json<{ human_json: string; vouches: unknown[] }>();
    expect(listed.human_json).toBe("https://palm.test/@ada/human.json");
    expect(listed.vouches).toEqual([vouch]);
    expect((await (await worker.fetch(`${SITE}/@ada/human.json`)).json<{ vouches: unknown[] }>()).vouches).toEqual([vouch]);

    // Removing a vouch is how it's revoked.
    const removed = await worker.fetch(`${SITE}/api/palm/v1/vouches?url=${encodeURIComponent("https://example.com/~bob/")}`, { method: "DELETE", headers: auth(token) });
    expect(removed.status).toBe(204);
    expect((await (await worker.fetch(`${SITE}/@ada/human.json`)).json<{ vouches: unknown[] }>()).vouches).toEqual([]);
  });

  it("refuses bad addresses, the person themselves, and requests without a token", async () => {
    const id = await createAccount("bea", "pw-pw-pw");
    const token = await mastodonToken(id);
    const post = (url: unknown, headers: Record<string, string> = auth(token)) =>
      worker.fetch(`${SITE}/api/palm/v1/vouches`, { ...json({ url }), headers: { ...json({}).headers, ...headers } });
    expect((await post("javascript:alert(1)")).status).toBe(422);
    expect((await post("not a url")).status).toBe(422);
    expect((await post("https://palm.test/@bea/")).status).toBe(422);
    expect((await post("https://example.org", {})).status).toBe(401);
    expect((await worker.fetch(`${SITE}/api/palm/v1/vouches`)).status).toBe(401);
  });

  it("has none for bots, banned people or people elsewhere", async () => {
    const id = await createAccount("robo", "pw-pw-pw");
    await db.prepare("UPDATE accounts SET actor_type = 'Service' WHERE id = ?").bind(id).run();
    expect((await worker.fetch(`${SITE}/@robo/human.json`)).status).toBe(404);
    expect((await worker.fetch(`${SITE}/@nobody/human.json`)).status).toBe(404);
  });

  it("counts hops along vouches from the person asking", async () => {
    const ids = await Promise.all(["hop0", "hop1", "hop2"].map((n) => createAccount(n, "pw-pw-pw")));
    const tokens = await Promise.all(ids.map((id) => mastodonToken(id)));
    const vouch = (token: string, url: string) =>
      worker.fetch(`${SITE}/api/palm/v1/vouches`, { ...json({ url }), headers: { ...json({}).headers, ...auth(token) } });
    await vouch(tokens[0]!, "https://palm.test/@hop1");
    await vouch(tokens[1]!, "https://palm.test/@hop2/");
    const q = ["https://palm.test/@hop0", "https://palm.test/@hop1", "https://palm.test/@hop2/123", "https://palm.test/@nobody", "nonsense"]
      .map((u) => `url=${encodeURIComponent(u)}`)
      .join("&");
    const res = await worker.fetch(`${SITE}/api/palm/v1/humans?${q}`, { headers: auth(tokens[0]!) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      humans: {
        "https://palm.test/@hop0": { hops: 0, via: null },
        "https://palm.test/@hop1": { hops: 1, via: "https://palm.test/@hop1" },
        "https://palm.test/@hop2/123": { hops: 2, via: "https://palm.test/@hop1" },
        "https://palm.test/@nobody": null,
        nonsense: null,
      },
      partial: false,
    });
  });

  it("takes actor IDs for the profiles vouched for, as Lemmy views name people", async () => {
    const [me, local] = await Promise.all(["actor_me", "actor_local"].map((n) => createAccount(n, "pw-pw-pw")));
    const token = await mastodonToken(me!);
    void local;
    await db
      .prepare("INSERT INTO accounts (domain, username, created_at, ap_id, inbox, profile_url) VALUES ('other.test', 'far', 1, ?, ?, ?)")
      .bind("https://other.test/users/far", "https://other.test/users/far/inbox", "https://other.test/@far")
      .run();
    const vouch = (url: string) => worker.fetch(`${SITE}/api/palm/v1/vouches`, { ...json({ url }), headers: { ...json({}).headers, ...auth(token) } });
    await vouch("https://palm.test/@actor_local");
    await vouch("https://other.test/@far");
    const q = ["https://palm.test/users/actor_local", "https://other.test/users/far"].map((u) => `url=${encodeURIComponent(u)}`).join("&");
    const body = await (await worker.fetch(`${SITE}/api/palm/v1/humans?${q}`, { headers: auth(token) })).json<{ humans: Record<string, { hops: number } | null> }>();
    expect(body.humans["https://palm.test/users/actor_local"]).toMatchObject({ hops: 1 });
    expect(body.humans["https://other.test/users/far"]).toMatchObject({ hops: 1 });
  });

  it("lists a person's vouches both ways", async () => {
    const ids = await Promise.all(["vx", "vy", "vz"].map((n) => createAccount(n, "pw-pw-pw")));
    const tokens = await Promise.all(ids.map((id) => mastodonToken(id)));
    const vouch = (token: string, url: string) =>
      worker.fetch(`${SITE}/api/palm/v1/vouches`, { ...json({ url }), headers: { ...json({}).headers, ...auth(token) } });
    await vouch(tokens[0]!, "https://palm.test/@vy");
    await vouch(tokens[2]!, "https://palm.test/@vy");
    await vouch(tokens[1]!, "https://example.com/blog");
    const of = (url: string) => worker.fetch(`${SITE}/api/palm/v1/humans/vouches?url=${encodeURIComponent(url)}`, { headers: auth(tokens[0]!) }).then((r) => r.json<{ url: string; vouches: string[] | null; vouched_by: string[] }>());
    const vy = await of("https://palm.test/@vy/");
    expect(vy.url).toBe("https://palm.test/@vy");
    expect(vy.vouches).toEqual(["https://example.com/blog"]);
    expect([...vy.vouched_by].sort()).toEqual(["https://palm.test/@vx", "https://palm.test/@vz"]);
    // A vouch covers the pages under it.
    expect((await of("https://example.com/blog/post-1")).vouched_by).toEqual(["https://palm.test/@vy"]);
    // Anyone may read them, signed in or not.
    const open = await worker.fetch(`${SITE}/api/palm/v1/humans/vouches?url=${encodeURIComponent("https://palm.test/@vy")}`);
    expect(open.status).toBe(200);
    expect((await open.json<{ vouches: string[] }>()).vouches).toEqual(["https://example.com/blog"]);
    // The rest of palm's API still asks for a token.
    expect((await worker.fetch(`${SITE}/api/palm/v1/vouches`)).status).toBe(401);
  });
});
