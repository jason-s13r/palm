import { describe, expect, it } from "vitest";
import { createAccount, db, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
const auth = (token: string) => ({ authorization: `Bearer ${token}` });

describe("palm's own API: other servers", () => {
  it("lists the servers behind what someone follows, with the APIs their software answers", async () => {
    const id = await createAccount("reader", "pw-pw-pw");
    const token = await mastodonToken(id);
    const now = Math.floor(Date.now() / 1000);
    const remote = await db
      .prepare("INSERT INTO accounts (username, domain, ap_id, created_at) VALUES ('ann', 'lemmy.example', 'https://lemmy.example/u/ann', ?) RETURNING id")
      .bind(now)
      .first<{ id: number }>();
    await db.prepare("INSERT INTO account_follows (account_id, target_id, created_at) VALUES (?, ?, ?)").bind(id, remote!.id, now).run();
    await db.prepare("INSERT INTO server_software (domain, software, version, checked_at) VALUES ('lemmy.example', 'lemmy', '0.19.9', ?)").bind(now).run();

    const res = await worker.fetch(`${SITE}/api/palm/v1/servers?scope=following`, { headers: auth(token) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ servers: [{ domain: "lemmy.example", software: "lemmy", apis: ["lemmy"], checked: true }] });
  });

  it("reads only public timelines for browsers, and only for people signed in", async () => {
    const token = await mastodonToken(await createAccount("proxied", "pw-pw-pw"));
    const ask = (url: string, headers: Record<string, string> = auth(token)) =>
      worker.fetch(`${SITE}/api/palm/v1/remote?url=${encodeURIComponent(url)}`, { headers });
    expect((await ask("https://lemmy.example/api/v3/user/login")).status).toBe(422);
    expect((await ask("http://lemmy.example/api/v3/post/list")).status).toBe(422);
    expect((await ask("https://127.0.0.1/api/v3/post/list")).status).toBe(422);
    expect((await ask("https://lemmy.example/api/v3/post/list", {})).status).toBe(401);
  });
});

describe("Mastodon's account search", () => {
  it("finds people by name, and only those you follow when asked", async () => {
    const me = await createAccount("searcher", "pw-pw-pw");
    const friend = await createAccount("searchfriend", "pw-pw-pw");
    await createAccount("searchstranger", "pw-pw-pw");
    await db.prepare("INSERT INTO account_follows (account_id, target_id, created_at) VALUES (?, ?, ?)").bind(me, friend, Math.floor(Date.now() / 1000)).run();
    const headers = auth(await mastodonToken(me));
    const all = await (await worker.fetch(`${SITE}/api/v1/accounts/search?q=search`, { headers })).json<{ username: string }[]>();
    expect(all.map((a) => a.username)).toEqual(expect.arrayContaining(["searchfriend", "searchstranger"]));
    const followed = await (await worker.fetch(`${SITE}/api/v1/accounts/search?q=search&following=true`, { headers })).json<{ username: string }[]>();
    expect(followed.map((a) => a.username)).toEqual(["searchfriend"]);
  });
});

describe("palm API: the cache of other servers", () => {
  it("lists what's cached per server, a key cached as missing first, and lets an admin clear one server", async () => {
    const S = "\u001f";
    const put = (key: string, value: string) => db.prepare("INSERT OR REPLACE INTO fedify_kv (key, value, expires_at) VALUES (?, ?, NULL)").bind(key, value).run();
    await put(`_fedify${S}remoteDocument${S}https://broken.example/c/x`, "{}");
    await put(`_fedify${S}publicKey${S}3${S}https://broken.example/c/x#main-key`, "null");
    await put(`_fedify${S}remoteDocument${S}https://fine.example/users/a`, "{}");
    await put(`_fedify${S}activityIdempotence${S}https://palm.test${S}https://broken.example/a/1${S}inbox`, "true");

    const user = await mastodonToken(await createAccount("cache_user", "pw-pw-pw"));
    expect((await worker.fetch(`${SITE}/api/palm/v1/admin/cache`, { headers: auth(user) })).status).toBe(403);

    const admin = await mastodonToken(await createAccount("cache_admin", "pw-pw-pw", "admin"));
    const list = await (await worker.fetch(`${SITE}/api/palm/v1/admin/cache`, { headers: auth(admin) })).json<{ servers: { host: string; total: number; missingKeys: number }[] }>();
    expect(list.servers[0]).toMatchObject({ host: "broken.example", total: 2, missingKeys: 1 });

    const cleared = await worker.fetch(`${SITE}/api/palm/v1/admin/cache?host=broken.example`, { method: "DELETE", headers: auth(admin) });
    expect(await cleared.json()).toEqual({ cleared: 2 });
    const left = await db.prepare("SELECT key FROM fedify_kv WHERE key LIKE '%example%'").all<{ key: string }>();
    // The other server's entry stays, and so does the record of an activity already handled.
    expect(left.results.map((r) => r.key.split(S)[1]).sort()).toEqual(["activityIdempotence", "remoteDocument"]);
  });
});
