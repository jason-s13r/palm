import { describe, expect, it } from "vitest";
import { createAccount, db, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
const API = `${SITE}/api/palm/v1/admin`;

/** Keys as a browser makes them for the admin pages. */
async function keys() {
  const rsa = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const ed = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pair = async (algorithm: string, k: CryptoKeyPair) => ({
    algorithm,
    publicJwk: await crypto.subtle.exportKey("jwk", k.publicKey),
    privateJwk: await crypto.subtle.exportKey("jwk", k.privateKey),
  });
  return [await pair("RSASSA-PKCS1-v1_5", rsa), await pair("Ed25519", ed)];
}

async function as(username: string, role: "user" | "admin") {
  const id = await createAccount(username, "password1", role);
  const token = await mastodonToken(id);
  const call = async <T = unknown>(method: string, path: string, body?: unknown) => {
    const res = await worker.fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
  return { id, call };
}

describe("admin pages: the CLI's commands", () => {
  it("is for admins only", async () => {
    const user = await as("adm_user", "user");
    expect((await user.call("GET", "/people")).status).toBe(403);
  });

  it("creates a person with keys made elsewhere, refusing keys that don't match", async () => {
    const admin = await as("adm_admin", "admin");
    const good = await keys();
    const other = await keys();
    // A private key from one pair with the public key of another.
    const mixed = [{ ...good[0]!, privateJwk: other[0]!.privateJwk }, good[1]!];
    expect((await admin.call("POST", "/people", { username: "adm_new", keys: mixed })).status).toBe(422);
    expect((await admin.call("POST", "/people", { username: "Bad Name!", keys: good })).status).toBe(422);
    const made = await admin.call<{ person: { username: string; keys: string[] }; password: string }>("POST", "/people", { username: "adm_new", keys: good });
    expect(made.status).toBe(200);
    expect(made.body.person).toMatchObject({ username: "adm_new", keys: expect.arrayContaining(["RSASSA-PKCS1-v1_5", "Ed25519"]) });
    expect(made.body.password.length).toBeGreaterThanOrEqual(16);
    expect((await admin.call("POST", "/people", { username: "adm_new", keys: good })).status).toBe(409);

    // Its actor publishes the RSA key.
    const actor = await (await worker.fetch(`${SITE}/users/adm_new`, { headers: { accept: "application/activity+json" } })).json<{ publicKey: { publicKeyPem: string } }>();
    expect(actor.publicKey.publicKeyPem).toContain("BEGIN PUBLIC KEY");
  });

  it("sets aliases and a move, imports follows, exports and deletes", async () => {
    const admin = await as("adm_ops", "admin");
    const list = await admin.call<{ id: string; username: string }[]>("GET", "/people?q=adm_ops");
    const target = await as("adm_target", "user");
    expect(list.body[0]!.username).toBe("adm_ops");
    expect((await admin.call("PUT", `/people/${target.id}/aliases`, { aliases: ["https://old.example/users/t"] })).status).toBe(204);
    expect((await admin.call("PUT", `/people/${target.id}/move`, { target: "https://new.example/users/t" })).status).toBe(204);
    const row = await db.prepare("SELECT also_known_as, moved_to FROM accounts WHERE id = ?").bind(target.id).first<{ also_known_as: string; moved_to: string }>();
    expect(row).toEqual({ also_known_as: '["https://old.example/users/t"]', moved_to: "https://new.example/users/t" });

    const imported = await admin.call<{ queued: number }>("POST", `/people/${target.id}/import`, { text: "Account address,Show boosts\nfriend@mastodon.example,true\n" });
    expect(imported.body.queued).toBe(1);
    const exported = await admin.call<{ account: { username: string } }>("GET", `/people/${target.id}/export`);
    expect(exported.body.account.username).toBe("adm_target");

    expect((await admin.call("DELETE", `/people/${admin.id}`)).status).toBe(422);
    expect((await admin.call("DELETE", `/people/${target.id}`)).status).toBe(204);
    expect(await db.prepare("SELECT deleted_at IS NOT NULL AS gone FROM accounts WHERE id = ?").bind(target.id).first("gone")).toBe(1);
  });

  it("creates communities, invites that sign people up with their keys, and spare keys", async () => {
    const admin = await as("adm_comm", "admin");
    const made = await admin.call<{ name: string }>("POST", "/communities", { name: "adm_place", title: "A place", keys: await keys() });
    expect(made.body.name).toBe("adm_place");
    const invites = await admin.call<{ codes: string[] }>("POST", "/invites", { invites: [await keys(), await keys()] });
    expect(invites.body.codes).toHaveLength(2);
    const listed = await admin.call<{ code: string; used_at: string | null }[]>("GET", "/invites");
    expect(listed.body.filter((i) => invites.body.codes.includes(i.code))).toHaveLength(2);
    expect((await admin.call("DELETE", `/invites/${invites.body.codes[1]}`)).status).toBe(204);
    const before = (await admin.call<{ count: number }>("GET", "/spare-keys")).body.count;
    expect((await admin.call<{ count: number }>("POST", "/spare-keys", { key_sets: [await keys()] })).body.count).toBe(before + 1);
  });

  it("sets a person's own video quota, which PeerTube's API then reports", async () => {
    const admin = await as("adm_video", "admin");
    const uploader = await as("adm_uploader", "user");
    expect((await admin.call("PUT", `/people/${uploader.id}/video-quota`, { mb: -1 })).status).toBe(422);
    const set = await admin.call<{ quota_mb: number; quota_bytes: number }>("PUT", `/people/${uploader.id}/video-quota`, { mb: 300 });
    expect(set.body).toEqual({ quota_mb: 300, quota_bytes: 300 * 1024 * 1024 });

    const video = await admin.call<{ default_quota_mb: number; people: { username: string; quota_mb: number | null }[]; runners: unknown[]; jobs: { counts: object } }>("GET", "/video");
    expect(video.status).toBe(200);
    expect(video.body.people).toContainEqual(expect.objectContaining({ username: "adm_uploader", quota_mb: 300 }));
    expect(video.body.runners).toEqual([]);

    const diag = await admin.call<{ backlog: Record<string, number> }>("GET", "/diagnostics");
    expect(diag.body.backlog).toHaveProperty("follow_imports");

    expect((await admin.call("PUT", `/people/${uploader.id}/video-quota`, { mb: null })).body).toMatchObject({ quota_mb: null });
    expect((await admin.call("POST", "/video/jobs/nope/retry")).status).toBe(404);
  });

  it("signs someone up from an invite link, once, and gives the browser's app a token", async () => {
    const admin = await as("adm_inviter", "admin");
    const { body } = await admin.call<{ codes: string[] }>("POST", "/invites", { invites: [await keys()] });
    const code = body.codes[0]!;
    const join = `${SITE}/api/palm/v1/join`;
    expect(await (await worker.fetch(`${join}/${code}`)).json()).toMatchObject({ open: true, domain: "palm.test" });

    const app = await (
      await worker.fetch(`${SITE}/api/v1/apps`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "palm web", redirect_uris: `${SITE}/login/callback`, scopes: "read write follow push" }),
      })
    ).json<{ client_id: string }>();
    const post = (b: object) => worker.fetch(join, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    expect((await post({ code, username: "Bad Name", password: "longenough1", client_id: app.client_id })).status).toBe(422);
    expect((await post({ code, username: "joiner", password: "short", client_id: app.client_id })).status).toBe(422);
    const ok = await post({ code, username: "joiner", password: "longenough1", client_id: app.client_id });
    expect(ok.status).toBe(200);
    const { access_token } = await ok.json<{ access_token: string }>();
    const me = await (await worker.fetch(`${SITE}/api/v1/accounts/verify_credentials`, { headers: { authorization: `Bearer ${access_token}` } })).json<{ username: string }>();
    expect(me.username).toBe("joiner");

    expect(await (await worker.fetch(`${join}/${code}`)).json()).toMatchObject({ open: false, reason: "used" });
    expect((await post({ code, username: "joiner2", password: "longenough1", client_id: app.client_id })).status).toBe(404);
    expect((await worker.fetch(`${SITE}/join/${code}`, { headers: { accept: "text/html" } })).status).toBe(200);
  });
});
