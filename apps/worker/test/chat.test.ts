import { describe, expect, it } from "vitest";
import { kvSet } from "@palm/db";
import { createAccount, db, giveKeys, MASTODON, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
/** Join, leave and other notices aside: the members' messages. */
const noSystem = <T,>(m: T) => !(m as { system?: unknown }).system;
const AP = { headers: { accept: "application/activity+json" } };

async function person(name: string) {
  const id = await createAccount(name, "pw-pw-pw");
  await giveKeys(id);
  const token = await mastodonToken(id);
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const call = async <T = Record<string, unknown>>(method: string, path: string, body?: unknown) => {
    const res = await worker.fetch(`${SITE}/api/palm/v1/chat${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  };
  return { id, call };
}

/** A person on another instance, with a key palm already holds. */
async function remotePerson(host: string, name: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const spki = new Uint8Array((await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer);
  const pem = `-----BEGIN PUBLIC KEY-----\n${btoa(String.fromCharCode(...spki))}\n-----END PUBLIC KEY-----`;
  const apId = `https://${host}/users/${name}`;
  await db.prepare("INSERT INTO remote_keys (key_id, owner, pem, fetched_at) VALUES (?, ?, ?, ?)").bind(`${apId}#main-key`, apId, pem, Date.now()).run();
  const now = Math.floor(Date.now() / 1000);
  const id = (await db
    .prepare("INSERT INTO accounts (domain, username, created_at, ap_id, inbox, fetched_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .bind(host, name, now, apId, `${apId}/inbox`, now)
    .first<{ id: number }>())!.id;
  return { id, apId, key: pair.privateKey, keyId: `${apId}#main-key`, pem };
}

/** Puts a remote person's actor in Fedify's cache, as another isolate would have kept it, so its signatures check without a fetch. */
async function cacheActor(p: { apId: string; pem: string }) {
  const actor = {
    "@context": ["https://www.w3.org/ns/activitystreams", "https://w3id.org/security/v1"],
    id: p.apId,
    type: "Person",
    preferredUsername: p.apId.split("/").at(-1),
    inbox: `${p.apId}/inbox`,
    publicKey: { id: `${p.apId}#main-key`, owner: p.apId, publicKeyPem: p.pem },
  };
  for (const url of [p.apId, `${p.apId}#main-key`]) {
    await kvSet(db, ["_fedify", "remoteDocument", url], { contextUrl: null, documentUrl: p.apId, document: actor }, 3600);
  }
}

/** Posts a signed delivery, as another instance would. */
async function deliver(path: string, activity: object, signer: { key: CryptoKey; keyId: string }) {
  const body = JSON.stringify(activity);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)));
  const digest = `SHA-256=${btoa(String.fromCharCode(...hash))}`;
  const date = new Date().toUTCString();
  const text = `(request-target): post ${path}\nhost: palm.test\ndate: ${date}\ndigest: ${digest}`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", signer.key, new TextEncoder().encode(text)));
  const signature = `keyId="${signer.keyId}",algorithm="rsa-sha256",headers="(request-target) host date digest",signature="${btoa(String.fromCharCode(...sig))}"`;
  return worker.fetch(`${SITE}${path}`, { method: "POST", headers: { "content-type": "application/activity+json", host: "palm.test", date, digest, signature }, body });
}

interface Server {
  id: string;
  uuid: string;
  url: string;
  handle: string;
  role: string | null;
  state: string | null;
  channels: { id: string; name: string; url: string; unread?: number }[];
  invites: { code: string; url: string }[];
  members: { account: { acct: string } | null; role: string }[];
}
interface Message {
  id: string;
  content: string;
  text: string;
  mine: boolean;
  deleted: boolean;
  reply_to: { id: string } | null;
  reactions: { emoji: string; count: number; me: boolean }[];
  account: { acct: string } | null;
}

describe("chat servers here", () => {
  it("makes a server with #general, and lets its members talk, react, edit and delete", async () => {
    const owner = await person("chatowner");
    const made = await owner.call<Server>("POST", "/servers", { name: "Kiwi Chat", public: true });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ handle: "kiwi_chat@palm.test", role: "owner", state: "active" });
    expect(made.body.channels.map((c) => c.name)).toEqual(["general"]);
    const general = made.body.channels[0]!.id;

    const friend = await person("chatfriend");
    // Not a member: can read a public server, can't write.
    expect((await friend.call("POST", `/channels/${general}/messages`, { content: "hi" })).status).toBe(404);
    const joined = await friend.call<Server>("POST", "/join", { query: "kiwi_chat@palm.test" });
    expect(joined.body).toMatchObject({ id: made.body.id, role: "member", state: "active" });

    const hello = await owner.call<Message>("POST", `/channels/${general}/messages`, { content: "Kia ora https://example.org" });
    expect(hello.body).toMatchObject({ text: "Kia ora https://example.org", mine: true });
    expect(hello.body.content).toContain('<a href="https://example.org"');
    const reply = await friend.call<Message>("POST", `/channels/${general}/messages`, { content: "Hello!", reply_to: hello.body.id });
    expect(reply.body.reply_to?.id).toBe(hello.body.id);

    // The owner has one unread (the reply); their own message doesn't count.
    const list = await owner.call<{ servers: Server[] }>("GET", "");
    expect(list.body.servers[0]!.channels[0]!.unread).toBe(1);
    await owner.call("POST", `/channels/${general}/read`, { last_id: reply.body.id });
    expect((await owner.call<{ servers: Server[] }>("GET", "")).body.servers[0]!.channels[0]!.unread).toBe(0);

    const reacted = await friend.call<Message>("POST", `/messages/${hello.body.id}/reactions`, { emoji: "🥝" });
    expect(reacted.body.reactions).toEqual([{ emoji: "🥝", count: 1, me: true }]);
    const unreacted = await friend.call<Message>("DELETE", `/messages/${hello.body.id}/reactions?emoji=${encodeURIComponent("🥝")}`);
    expect(unreacted.body.reactions).toEqual([]);

    expect((await friend.call("PATCH", `/messages/${hello.body.id}`, { content: "mine now" })).status).toBe(404);
    const edited = await friend.call<Message>("PATCH", `/messages/${reply.body.id}`, { content: "Hello again" });
    expect(edited.body.text).toBe("Hello again");
    // The owner may remove anyone's message; others only their own.
    expect((await friend.call("DELETE", `/messages/${hello.body.id}`)).status).toBe(403);
    expect((await owner.call("DELETE", `/messages/${reply.body.id}`)).status).toBe(204);

    const messages = await owner.call<{ messages: Message[] }>("GET", `/channels/${general}/messages`);
    expect(messages.body.messages.filter(noSystem).map((m) => [m.text, m.deleted])).toEqual([
      ["Kia ora https://example.org", false],
      ["", true],
    ]);
  });

  it("keeps a private server to people with an invite, and lets admins run it", async () => {
    const owner = await person("privowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Whānau", slug: "whanau" })).body;
    const stranger = await person("privstranger");
    expect((await stranger.call("GET", `/servers/${server.id}`)).status).toBe(404);
    expect((await stranger.call("POST", "/join", { query: "whanau@palm.test" })).status).toBe(403);

    const invite = (await owner.call<{ code: string; url: string }>("POST", `/servers/${server.id}/invites`, { max_uses: 1 })).body;
    expect(invite.url).toBe(`https://palm.test/chat/invite/${invite.code}`);
    const preview = await worker.fetch(`${SITE}/api/federation/invites/${invite.code}`);
    expect(await preview.json()).toMatchObject({ serverId: server.url, server: { name: "Whānau" } });
    expect((await stranger.call<Server>("POST", "/join", { query: invite.url })).body.state).toBe("active");
    // Used up.
    const late = await person("privlate");
    expect((await late.call("POST", "/join", { query: invite.url })).status).toBe(404);

    expect((await stranger.call("POST", `/servers/${server.id}/channels`, { name: "random" })).status).toBe(403);
    const channel = await owner.call<{ id: string; name: string }>("POST", `/servers/${server.id}/channels`, { name: "Dinner Plans" });
    expect(channel.body.name).toBe("dinner-plans");

    const kicked = await owner.call<Server>("POST", `/servers/${server.id}/members/${stranger.id}`, { action: "ban" });
    expect(kicked.body.members.map((m) => m.account?.acct)).toEqual(["privowner"]);
    expect((await stranger.call("GET", `/servers/${server.id}`)).status).toBe(404);

    // Only the owner deletes it.
    expect((await owner.call("DELETE", `/servers/${server.id}`)).status).toBe(204);
    expect((await owner.call<{ servers: Server[] }>("GET", "")).body.servers.find((s) => s.id === server.id)).toBeUndefined();
  });

  it("publishes a server as a Harmony Group, with channels for readers only when it's private", async () => {
    const owner = await person("groupowner");
    const open = (await owner.call<Server>("POST", "/servers", { name: "Open", public: true })).body;
    const closed = (await owner.call<Server>("POST", "/servers", { name: "Closed" })).body;

    const group = await (await worker.fetch(open.url, AP)).json<Record<string, unknown>>();
    expect(group).toMatchObject({ id: open.url, type: "Group", "harmony:type": "ChatServer", preferredUsername: "open", inbox: `${open.url}/inbox` });
    expect((group.publicKey as { id: string }).id).toBe(`${open.url}#main-key`);
    expect(group["harmony:channels"]).toEqual([expect.objectContaining({ type: "harmony:TextChannel", name: "general", id: open.channels[0]!.url })]);

    const stub = await (await worker.fetch(closed.url, AP)).json<Record<string, unknown>>();
    expect(stub["harmony:channels"]).toBeUndefined();
    expect(stub.publicKey).toBeDefined();
    expect((await worker.fetch(`${closed.url}/members`, AP)).status).toBe(404);

    const finger = await (await worker.fetch(`${SITE}/.well-known/webfinger?resource=acct:open@palm.test`)).json<{ links: { href: string }[] }>();
    expect(finger.links[0]!.href).toBe(open.url);
    // A browser on the server's address gets the web app.
    expect((await worker.fetch(open.url, { headers: { accept: "text/html" } })).headers.get("content-type")).toContain("text/html");
  });
});

describe("chat over federation", () => {
  it("lets someone from another instance join a server here and write in it", async () => {
    const owner = await person("fedowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Fed", public: true })).body;
    const general = server.channels[0]!;
    const path = new URL(server.url).pathname + "/inbox";
    const ann = await remotePerson("harmony.test", "ann");
    const signer = { key: ann.key, keyId: ann.keyId };

    expect((await deliver(path, { id: "https://harmony.test/joins/1", type: "Join", actor: ann.apId, object: server.url }, signer)).status).toBe(202);
    const members = (await owner.call<Server>("GET", `/servers/${server.id}`)).body.members.map((m) => m.account?.acct);
    expect(members).toContain("ann@harmony.test");

    const note = {
      id: "https://harmony.test/messages/aaaaaaaa-1111",
      type: "Note",
      attributedTo: ann.apId,
      content: "<p>Hi from Harmony</p>",
      "harmony:rawContent": "Hi from Harmony",
      context: general.url,
      "harmony:serverId": server.url,
    };
    expect((await deliver(path, { id: `${note.id}#create`, type: "Create", actor: ann.apId, object: note }, signer)).status).toBe(202);
    // Someone else's name on it: dropped.
    const forged = { ...note, id: "https://harmony.test/messages/bbbbbbbb-2222", attributedTo: "https://harmony.test/users/bob" };
    await deliver(path, { type: "Create", actor: ann.apId, object: forged }, signer);
    await deliver(path, { id: "https://harmony.test/likes/1", type: "Like", actor: ann.apId, object: note.id, content: "🎉" }, signer);

    const messages = (await owner.call<{ messages: Message[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem);
    expect(messages.map((m) => [m.account?.acct, m.text, m.reactions.map((r) => r.emoji)])).toEqual([["ann@harmony.test", "Hi from Harmony", ["🎉"]]]);

    await deliver(path, { type: "Undo", actor: ann.apId, object: { id: "https://harmony.test/likes/1", type: "Like" } }, signer);
    await deliver(path, { type: "Delete", actor: "https://harmony.test/servers/x", object: note.id }, signer);
    const after = (await owner.call<{ messages: Message[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem);
    expect(after.map((m) => [m.deleted, m.reactions.length])).toEqual([[true, 0]]);

    // Unsigned deliveries are refused.
    const unsigned = await worker.fetch(`${SITE}${path}`, { method: "POST", headers: { "content-type": "application/activity+json" }, body: JSON.stringify({ type: "Leave", actor: ann.apId, object: server.url }) });
    expect(unsigned.status).toBe(401);
  });

  it("keeps a copy of a server elsewhere: its Accept, and the messages its Group relays", async () => {
    const me = await person("copymember");
    const group = await remotePerson("harmony.test", "group-copy");
    const uuid = "c0ffee00-1234-4abc-8def-000000000001";
    const groupId = `https://harmony.test/servers/${uuid}`;
    // The Group's key, as palm would have it after fetching the Group.
    await db.prepare("UPDATE remote_keys SET key_id = ?, owner = ? WHERE owner = ?").bind(`${groupId}#main-key`, groupId, group.apId).run();
    const groupSigner = { key: group.key, keyId: `${groupId}#main-key` };
    const now = Math.floor(Date.now() / 1000);
    const serverId = (await db
      .prepare(
        "INSERT INTO chat_servers (uuid, ap_id, local, domain, slug, name, inbox, created_at, updated_at) VALUES (?, ?, 0, 'harmony.test', 'lounge', 'Lounge', ?, ?, ?) RETURNING id",
      )
      .bind(uuid, groupId, `${groupId}/inbox`, now, now)
      .first<{ id: number }>())!.id;
    const channelUrl = `${groupId}/channels/c0ffee00-0000-4000-8000-000000000002`;
    const channelId = (await db
      .prepare("INSERT INTO chat_channels (server_id, uuid, ap_id, name, created_at) VALUES (?, 'c0ffee00-0000-4000-8000-000000000002', ?, 'lounge', ?) RETURNING id")
      .bind(serverId, channelUrl, now)
      .first<{ id: number }>())!.id;
    const joinId = "https://palm.test/users/copymember#chat-join/1";
    await db.prepare("INSERT INTO chat_members (server_id, account_id, role, state, join_ap_id, joined_at) VALUES (?, ?, 'member', 'pending', ?, ?)").bind(serverId, me.id, joinId, now).run();

    // The Accept comes to the person's own inbox.
    expect((await deliver("/users/copymember/inbox", { type: "Accept", actor: groupId, object: joinId }, groupSigner)).status).toBe(202);
    const listed = (await me.call<{ servers: Server[] }>("GET", "")).body.servers.find((s) => s.url === groupId);
    expect(listed?.state).toBe("active");

    const bea = await remotePerson("harmony.test", "bea");
    const note = { id: "https://harmony.test/messages/dddddddd-3333", type: "Note", attributedTo: bea.apId, content: "<p>Welcome</p>", context: channelUrl, "harmony:serverId": groupId };
    const relay = { id: `${groupId}/relays/1`, type: "Announce", actor: groupId, object: { type: "Create", actor: bea.apId, object: note } };
    // Only the Group may relay.
    await deliver(`/servers/${uuid}/inbox`, relay, { key: bea.key, keyId: bea.keyId });
    expect((await me.call<{ messages: Message[] }>("GET", `/channels/${channelId}/messages`)).body.messages.filter(noSystem)).toEqual([]);
    expect((await deliver(`/servers/${uuid}/inbox`, relay, groupSigner)).status).toBe(202);
    const messages = (await me.call<{ messages: Message[] }>("GET", `/channels/${channelId}/messages`)).body.messages.filter(noSystem);
    expect(messages.map((m) => [m.account?.acct, m.text])).toEqual([["bea@harmony.test", "Welcome"]]);

    // Writing there is stored here and sent to the Group.
    const sent = await me.call<Message>("POST", `/channels/${channelId}/messages`, { content: "Thanks!" });
    expect(sent.status).toBe(200);

    // Removed by the Group: the copy goes from their list.
    await deliver(`/servers/${uuid}/inbox`, { type: "Remove", actor: groupId, object: "https://palm.test/users/copymember", target: `${groupId}/members` }, groupSigner);
    expect((await me.call<{ servers: Server[] }>("GET", "")).body.servers.find((s) => s.url === groupId)).toBeUndefined();
  });
});

describe("chat: Markdown, mentions, pins and the directory", () => {
  it("renders Markdown, links and counts mentions, pins for admins, and lists public groups", async () => {
    const owner = await person("mdowner");
    const pal = await person("mdpal");
    const group = (await owner.call<Server>("POST", "/servers", { name: "Markdown", public: true })).body;
    await pal.call("POST", "/join", { query: group.handle });
    const channel = group.channels[0]!.id;

    const sent = await owner.call<Message & { mentions_me: boolean }>("POST", `/channels/${channel}/messages`, { content: "**hi** @mdpal, see `code`" });
    expect(sent.body.content).toContain("<strong>hi</strong>");
    expect(sent.body.content).toContain("<code>code</code>");
    expect(sent.body.content).toContain('href="https://palm.test/@mdpal"');

    // Pal has one unread mention, and sees the message as mentioning them.
    const list = await pal.call<{ servers: (Server & { channels: { mentions: number }[] })[] }>("GET", "");
    expect(list.body.servers.find((s) => s.id === group.id)!.channels[0]!.mentions).toBe(1);
    const seenByPal = await pal.call<{ messages: (Message & { mentions_me: boolean })[] }>("GET", `/channels/${channel}/messages`);
    expect(seenByPal.body.messages.filter(noSystem)[0]!.mentions_me).toBe(true);

    // Pins: admins only.
    expect((await pal.call("POST", `/messages/${sent.body.id}/pin`)).status).toBe(403);
    expect((await owner.call<Message & { pinned_at: string | null }>("POST", `/messages/${sent.body.id}/pin`)).body.pinned_at).not.toBeNull();
    expect((await pal.call<{ messages: Message[] }>("GET", `/channels/${channel}/pins`)).body.messages.filter(noSystem).map((m) => m.id)).toEqual([sent.body.id]);

    expect((await pal.call("POST", `/channels/${channel}/typing`)).status).toBe(204);

    const dir = await (await worker.fetch(`${SITE}/servers/directory`, AP)).json<{ orderedItems: { id: string }[] }>();
    expect(dir.orderedItems.map((i) => i.id)).toContain(group.url);
  });
});

describe("chat webhooks", () => {
  it("post Discord-style messages under the name they give, for admins to make and take away", async () => {
    const owner = await person("hookowner");
    const group = (await owner.call<Server>("POST", "/servers", { name: "Hooks" })).body;
    const channel = group.channels[0]!.id;
    const hook = (await owner.call<{ id: string; url: string }>("POST", `/channels/${channel}/webhooks`, { name: "CI" })).body;
    expect(hook.url).toMatch(/^https:\/\/palm\.test\/webhooks\/channels\/\d+\/[\w-]+$/);

    const post = (body: unknown, url = hook.url) => worker.fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ content: "Build passed", username: "GitHub", embeds: [{ title: "main", url: "https://example.org/run/1", description: "all green" }] })).status).toBe(204);
    expect((await post({ content: "nope" }, hook.url.replace(/[\w-]+$/, "wrongwrongwrongwrongwrong"))).status).toBe(404);
    expect((await post({})).status).toBe(400);

    const messages = (await owner.call<{ messages: (Message & { webhook: boolean; account: { display_name: string } })[] }>("GET", `/channels/${channel}/messages`)).body.messages.filter(noSystem);
    expect(messages.map((m) => [m.account.display_name, m.webhook])).toEqual([["GitHub", true]]);
    expect(messages[0]!.content).toContain('<a href="https://example.org/run/1"');

    expect((await owner.call("DELETE", `/webhooks/${hook.id}`)).status).toBe(204);
    expect((await post({ content: "gone" })).status).toBe(404);
  });
});

describe("chat: threads, polls, emoji and private channels", () => {
  interface Full extends Message {
    uri: string;
    thread: { id: string; name: string; count: number } | null;
    poll: { options: { title: string; votes: number }[]; multiple: boolean; voters: number; voted: number[]; expired: boolean } | null;
  }

  it("keeps a thread's messages out of the channel and counts them on its first message", async () => {
    const owner = await person("threadowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Threads", public: true })).body;
    const general = server.channels[0]!.id;
    const first = (await owner.call<Full>("POST", `/channels/${general}/messages`, { content: "Plans for Saturday" })).body;
    const thread = await owner.call<{ id: string; name: string }>("POST", `/messages/${first.id}/thread`, { name: "Saturday" });
    expect(thread.body.name).toBe("Saturday");
    // Starting it again gives the same thread.
    expect((await owner.call<{ id: string }>("POST", `/messages/${first.id}/thread`, {})).body.id).toBe(thread.body.id);

    await owner.call("POST", `/threads/${thread.body.id}/messages`, { content: "Beach?" });
    await owner.call("POST", `/threads/${thread.body.id}/messages`, { content: "Or the bush" });
    const inThread = (await owner.call<{ messages: Full[] }>("GET", `/threads/${thread.body.id}/messages`)).body.messages.filter(noSystem);
    expect(inThread.map((m) => m.text)).toEqual(["Beach?", "Or the bush"]);
    const inChannel = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general}/messages`)).body.messages.filter(noSystem);
    expect(inChannel.map((m) => [m.text, m.thread?.count])).toEqual([["Plans for Saturday", 2]]);
  });

  it("takes votes in a poll, one each unless it allows several", async () => {
    const owner = await person("pollowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Polls", public: true })).body;
    const general = server.channels[0]!.id;
    const friend = await person("pollfriend");
    await friend.call("POST", "/join", { query: server.handle });

    expect((await owner.call("POST", `/channels/${general}/messages`, { content: "Lunch?", poll: { options: ["Pies"] } })).status).toBe(422);
    const poll = (await owner.call<Full>("POST", `/channels/${general}/messages`, { content: "Lunch?", poll: { options: ["Pies", "Sushi", "Fish and chips"] } })).body;
    expect(poll.poll).toMatchObject({ multiple: false, voters: 0, voted: [] });

    expect((await friend.call("POST", `/messages/${poll.id}/votes`, { choices: [0, 1] })).status).toBe(422);
    const voted = (await friend.call<Full>("POST", `/messages/${poll.id}/votes`, { choices: [2] })).body;
    expect(voted.poll).toMatchObject({ voters: 1, voted: [2] });
    // Votes are final, as Harmony's.
    expect((await friend.call("POST", `/messages/${poll.id}/votes`, { choices: [1] })).status).toBe(422);
    await owner.call("POST", `/messages/${poll.id}/votes`, { choices: [2] });
    const seen = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general}/messages`)).body.messages.filter(noSystem)[0]!;
    expect(seen.poll!.options.map((o) => o.votes)).toEqual([0, 0, 2]);
    expect(seen.poll!.voted).toEqual([2]);
  });

  it("lets admins add emoji, which the Group lists", async () => {
    const owner = await person("emojiowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Emoji", public: true })).body;
    const token = await mastodonToken(owner.id);
    const form = new FormData();
    form.append("file", new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], "kiwi.png", { type: "image/png" }));
    const media = await (await worker.fetch(`${MASTODON}/api/v2/media`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form })).json<{ id: string }>();

    expect((await owner.call("POST", `/servers/${server.id}/emojis`, { shortcode: "x", media_id: media.id })).status).toBe(422);
    const added = await owner.call<{ shortcode: string; url: string }[]>("POST", `/servers/${server.id}/emojis`, { shortcode: ":kiwi:", media_id: media.id });
    expect(added.body.map((e) => e.shortcode)).toEqual(["kiwi"]);
    const friend = await person("emojifriend");
    await friend.call("POST", "/join", { query: server.handle });
    expect((await friend.call("POST", `/servers/${server.id}/emojis`, { shortcode: "mine", media_id: media.id })).status).toBe(403);

    const group = await (await worker.fetch(server.url, AP)).json<Record<string, unknown>>();
    expect(group["harmony:emojis"]).toEqual([expect.objectContaining({ type: "Emoji", name: ":kiwi:", icon: expect.objectContaining({ url: added.body[0]!.url }) })]);
  });

  it("shows a private channel to admins and the people added, and no one else", async () => {
    const owner = await person("privchowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Private bits", public: true })).body;
    const mods = (await owner.call<{ id: string }>("POST", `/servers/${server.id}/channels`, { name: "mods", private: true })).body;
    const friend = await person("privchfriend");
    const other = await person("privchother");
    await friend.call("POST", "/join", { query: server.handle });
    await other.call("POST", "/join", { query: server.handle });

    await owner.call("POST", `/channels/${mods.id}/messages`, { content: "Secret plans" });
    const names = async (who: typeof owner) => (await who.call<Server>("GET", `/servers/${server.id}`)).body.channels.map((c) => c.name);
    expect(await names(friend)).toEqual(["general"]);
    expect((await friend.call("GET", `/channels/${mods.id}/messages`)).status).toBe(404);
    expect((await friend.call("POST", `/channels/${mods.id}/messages`, { content: "let me in" })).status).toBe(404);

    expect((await owner.call("POST", `/channels/${mods.id}/members/${friend.id}`)).status).toBe(204);
    expect(await names(friend)).toEqual(["general", "mods"]);
    expect((await friend.call<{ messages: Message[] }>("GET", `/channels/${mods.id}/messages`)).body.messages.filter(noSystem).map((m) => m.text)).toEqual(["Secret plans"]);
    expect(await names(other)).toEqual(["general"]);

    const group = await (await worker.fetch(server.url, AP)).json<{ "harmony:channels": { name: string; "harmony:private"?: boolean }[] }>();
    expect(group["harmony:channels"].find((c) => c.name === "mods")?.["harmony:private"]).toBe(true);
  });

  it("counts a vote from another instance and takes a thread started there", async () => {
    const owner = await person("fedpollowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Fed polls", public: true })).body;
    const general = server.channels[0]!;
    const path = new URL(server.url).pathname + "/inbox";
    const cam = await remotePerson("harmony.test", "cam");
    const signer = { key: cam.key, keyId: cam.keyId };
    await deliver(path, { id: "https://harmony.test/joins/2", type: "Join", actor: cam.apId, object: server.url }, signer);

    const poll = (await owner.call<Full>("POST", `/channels/${general.id}/messages`, { content: "Tea or coffee?", poll: { options: ["Tea", "Coffee"] } })).body;
    const vote = { id: "https://harmony.test/messages/eeeeeeee-4444", type: "Note", attributedTo: cam.apId, name: "Coffee", inReplyTo: poll.uri, to: [server.url] };
    expect((await deliver(path, { id: `${vote.id}#create`, type: "Create", actor: cam.apId, object: vote }, signer)).status).toBe(202);
    const counted = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem)[0]!;
    expect(counted.poll!.options.map((o) => o.votes)).toEqual([0, 1]);

    const thread = {
      id: "https://harmony.test/threads/ffffffff-5555",
      type: "ChatThread",
      name: "Brewing",
      attributedTo: cam.apId,
      context: general.url,
      inReplyTo: poll.uri,
      "harmony:serverId": server.url,
    };
    expect((await deliver(path, { id: `${thread.id}#create`, type: "Create", actor: cam.apId, object: thread }, signer)).status).toBe(202);
    const note = {
      id: "https://harmony.test/messages/ffffffff-6666",
      type: "Note",
      attributedTo: cam.apId,
      content: "<p>Pour-over</p>",
      context: general.url,
      "harmony:serverId": server.url,
      "harmony:threadId": thread.id,
    };
    await deliver(path, { id: `${note.id}#create`, type: "Create", actor: cam.apId, object: note }, signer);
    const top = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem);
    expect(top.map((m) => [m.text, m.thread?.name, m.thread?.count])).toEqual([["Tea or coffee?", "Brewing", 1]]);
  });
});

describe("chat: Harmony's formats", () => {
  /** A copy here of a group hosted on harmony.test, with one channel, and a member here. */
  async function harmonyCopy(name: string) {
    const me = await person(name);
    const group = await remotePerson("harmony.test", `${name}-group`);
    const uuid = crypto.randomUUID();
    const groupId = `https://harmony.test/servers/${uuid}`;
    await db.prepare("UPDATE remote_keys SET key_id = ?, owner = ? WHERE owner = ?").bind(`${groupId}#main-key`, groupId, group.apId).run();
    const now = Math.floor(Date.now() / 1000);
    const serverId = (await db
      .prepare("INSERT INTO chat_servers (uuid, ap_id, local, domain, slug, name, inbox, created_at, updated_at) VALUES (?, ?, 0, 'harmony.test', ?, 'Lounge', ?, ?, ?) RETURNING id")
      .bind(uuid, groupId, name, `${groupId}/inbox`, now, now)
      .first<{ id: number }>())!.id;
    const channelUuid = crypto.randomUUID();
    const channelUrl = `${groupId}/channels/${channelUuid}`;
    const channelId = (await db
      .prepare("INSERT INTO chat_channels (server_id, uuid, ap_id, name, created_at) VALUES (?, ?, ?, 'general', ?) RETURNING id")
      .bind(serverId, channelUuid, channelUrl, now)
      .first<{ id: number }>())!.id;
    await db.prepare("INSERT INTO chat_members (server_id, account_id, role, state, joined_at) VALUES (?, ?, 'member', 'active', ?)").bind(serverId, me.id, now).run();
    const signer = { key: group.key, keyId: `${groupId}#main-key` };
    const send = (activity: object) => deliver(`/servers/${uuid}/inbox`, activity, signer);
    return { me, uuid, groupId, serverId, channelId, channelUrl, channelUuid, send };
  }

  interface Shown extends Message {
    encrypted: boolean;
    envelope: unknown;
    poll: { options: { title: string; votes: number }[]; voters: number } | null;
    webhook: boolean;
  }

  it("reads what a Harmony host relays: serverId as a UUID, message parts, polls, bots and encrypted messages", async () => {
    const copy = await harmonyCopy("hfmt");
    const dee = await remotePerson("harmony.test", "dee");
    const relay = (inner: object, n: number) => copy.send({ id: `${copy.groupId}/relays/${n}`, type: "Announce", actor: copy.groupId, object: inner });
    const note = (id: string, extra: object) => ({
      type: "Note",
      id: `https://harmony.test/messages/${id}`,
      attributedTo: dee.apId,
      content: "<p>ignored when parts are given</p>",
      context: copy.channelUrl,
      "harmony:serverId": copy.uuid,
      ...extra,
    });
    await relay({ type: "Create", actor: dee.apId, object: note("m1", { "harmony:rawContent": [{ type: "text", text: "Hi " }, { type: "mention", username: "hfmt", domain: "palm.test", isLocal: false }, { type: "text", text: " see " }, { type: "url", url: "https://example.org", label: "this" }] }) }, 1);
    const poll = note("m2", {
      content: "📊 Lunch?<br />1. Pies<br />2. Sushi",
      "harmony:poll": { type: "Question", name: "Lunch?", oneOf: [{ type: "Note", name: "Pies", replies: { type: "Collection", totalItems: 1 } }, { type: "Note", name: "Sushi", replies: { type: "Collection", totalItems: 0 } }], votersCount: 1 },
    });
    await relay({ type: "Create", actor: dee.apId, object: poll }, 2);
    await relay({ type: "Create", actor: dee.apId, object: note("m3", { content: "<p>c2VjcmV0</p>", "harmony:encrypted": true }) }, 3);
    // A webhook's message is the Group's own, naming its author.
    await copy.send({
      type: "Create",
      actor: copy.groupId,
      object: { type: "Note", id: `https://harmony.test/messages/m4`, attributedTo: copy.groupId, content: "<p>Deploy finished</p>", context: copy.channelUrl, "harmony:serverId": copy.uuid, "harmony:author": { kind: "webhook", id: "w1", name: "Deployer" } },
    });
    // The host's new counts: the Group's Update of the Question.
    await copy.send({ type: "Update", actor: copy.groupId, object: { type: "Question", id: poll.id, name: "Lunch?", oneOf: [{ type: "Note", name: "Pies", replies: { type: "Collection", totalItems: 1 } }, { type: "Note", name: "Sushi", replies: { type: "Collection", totalItems: 3 } }], votersCount: 4 } });

    const shown = (await copy.me.call<{ messages: Shown[] }>("GET", `/channels/${copy.channelId}/messages`)).body.messages.filter(noSystem);
    expect(shown.map((m) => m.text)).toEqual(["Hi @hfmt@palm.test see [this](https://example.org)", "Lunch?", "", "Deploy finished"]);
    expect(shown[1]!.poll).toMatchObject({ voters: 4, options: [{ title: "Pies", votes: 1 }, { title: "Sushi", votes: 3 }] });
    expect(shown[2]).toMatchObject({ encrypted: true, envelope: null, content: "" });
    expect(shown[3]).toMatchObject({ webhook: true, account: { display_name: "Deployer" } });

    // Voting from here goes to the host and counts at once; it's final.
    expect((await copy.me.call("POST", `/messages/${shown[1]!.id}/votes`, { choices: [0] })).status).toBe(200);
    expect((await copy.me.call("POST", `/messages/${shown[1]!.id}/votes`, { choices: [1] })).status).toBe(422);
  });

  it("keeps the host's roles and encryption flags from its Group, and members' roles from MemberRoles", async () => {
    const copy = await harmonyCopy("hroles");
    const roleId = `${copy.groupId}/roles/${crypto.randomUUID()}`;
    const group = {
      id: copy.groupId,
      type: "Group",
      "harmony:type": "ChatServer",
      name: "Lounge",
      inbox: `${copy.groupId}/inbox`,
      "harmony:public": false,
      "harmony:channels": [
        { type: "harmony:TextChannel", id: copy.channelUrl, localId: copy.channelUuid, name: "general", position: 0, channelType: "text", "harmony:encryption": { messages: true } },
      ],
      "harmony:roles": [{ type: "harmony:Role", id: roleId, name: "Mods", color: "#ff8800", position: 2, hoist: true, mentionable: false }],
    };
    expect((await copy.send({ type: "Update", actor: copy.groupId, object: group })).status).toBe(202);
    const server = (await copy.me.call<Server & { public: boolean; roles: { name: string; color: string }[]; channels: { encrypted: boolean }[] }>("GET", `/servers/${copy.serverId}`)).body;
    expect(server).toMatchObject({ public: false, roles: [{ name: "Mods", color: "#ff8800" }], channels: [{ encrypted: true }] });

    await copy.send({ type: "Update", actor: copy.groupId, object: { type: "harmony:MemberRoles", member: "https://palm.test/users/hroles", roles: [roleId] } });
    const members = (await copy.me.call<{ members: { role_ids: string[] }[]; roles: { id: string }[] }>("GET", `/servers/${copy.serverId}`)).body;
    expect(members.members[0]!.role_ids).toEqual([members.roles[0]!.id]);

    // Encrypted on its host: nothing can be written in it from here.
    expect((await copy.me.call("POST", `/channels/${copy.channelId}/messages`, { content: "hi" })).status).toBe(403);
  });

  it("sends Harmony's format: serverId as the UUID, message parts, polls on Notes, roles and flags on the Group", async () => {
    const owner = await person("hsender");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Sender", public: true })).body;
    const general = server.channels[0]!;
    const poll = (await owner.call<Message & { uri: string }>("POST", `/channels/${general.id}/messages`, { content: "Tea?", poll: { options: ["Yes", "No"] } })).body;
    const note = await (await worker.fetch(poll.uri, AP)).json<Record<string, unknown>>();
    expect(note).toMatchObject({
      type: "Note",
      "harmony:serverId": server.uuid,
      "harmony:rawContent": [{ type: "text", text: "📊 Tea?\n1. Yes\n2. No" }],
      "harmony:poll": { type: "Question", name: "Tea?", oneOf: [{ name: "Yes" }, { name: "No" }] },
    });

    await owner.call("POST", `/servers/${server.id}/roles`, { name: "Crew", color: "#00aa88" });
    await owner.call("PATCH", `/channels/${general.id}`, { encrypted: true });
    const group = await (await worker.fetch(server.url, AP)).json<Record<string, unknown>>();
    expect(group).toMatchObject({ "harmony:polls": true, "harmony:roles": [{ type: "harmony:Role", name: "Crew", color: "#00aa88" }] });
    expect((group["harmony:channels"] as Record<string, unknown>[])[0]).toMatchObject({ "harmony:encryption": { messages: true } });
  });

  it("takes a member's message whose channel URL names the member's own instance, by the channel's UUID", async () => {
    const owner = await person("huuidowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Uuids", public: true })).body;
    const general = server.channels[0]!;
    const path = new URL(server.url).pathname + "/inbox";
    const eve = await remotePerson("harmony.test", "eve");
    const signer = { key: eve.key, keyId: eve.keyId };
    await deliver(path, { id: "https://harmony.test/joins/9", type: "Join", actor: eve.apId, object: server.url }, signer);
    const channelUuid = new URL(general.url).pathname.split("/").at(-1);
    const note = {
      id: "https://harmony.test/messages/u1",
      type: "Note",
      attributedTo: eve.apId,
      content: "<p>From Harmony</p>",
      context: `https://harmony.test/servers/${server.uuid}/channels/${channelUuid}`,
      "harmony:serverId": server.uuid,
    };
    await deliver(path, { id: `${note.id}/activity`, type: "Create", actor: eve.apId, object: note }, signer);
    const messages = (await owner.call<{ messages: Message[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem);
    expect(messages.map((m) => m.text)).toEqual(["From Harmony"]);
  });
});

describe("chat: roles and end-to-end encryption", () => {
  it("opens a private channel to a role's holders", async () => {
    const owner = await person("roleowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Roles", public: true })).body;
    const friend = await person("rolefriend");
    await friend.call("POST", "/join", { query: server.handle });
    const mods = (await owner.call<{ id: string }>("POST", `/servers/${server.id}/channels`, { name: "mods", private: true })).body;
    const role = (await owner.call<{ id: string }>("POST", `/servers/${server.id}/roles`, { name: "Mods", color: "#123456" })).body;
    expect((await friend.call("POST", `/servers/${server.id}/roles`, { name: "Me" })).status).toBe(403);
    await owner.call("POST", `/channels/${mods.id}/roles/${role.id}`);
    const names = async () => (await friend.call<Server>("GET", `/servers/${server.id}`)).body.channels.map((c) => c.name);
    expect(await names()).toEqual(["general"]);
    await owner.call("PUT", `/servers/${server.id}/members/${friend.id}/roles`, { role_ids: [role.id] });
    expect(await names()).toEqual(["general", "mods"]);
  });

  it("stores envelopes it can't read, wraps keys only for devices that may read the channel, and answers requests", async () => {
    const owner = await person("e2eowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Secrets", public: true })).body;
    const general = server.channels[0]!;
    const friend = await person("e2efriend");
    await friend.call("POST", "/join", { query: server.handle });
    const stranger = await person("e2estranger");

    const jwk = async () => {
      const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
      const { kty, crv, x, y } = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
      return { kty, crv, x, y };
    };
    const device = async (who: typeof owner) =>
      (await who.call<{ id: string }>("POST", "/devices", { uuid: crypto.randomUUID(), name: "Test", ecdh_key: await jwk(), signing_key: await jwk() })).body.id;
    // A private key is refused.
    expect((await owner.call("POST", "/devices", { uuid: crypto.randomUUID(), name: "x", ecdh_key: { ...(await jwk()), d: "secret" }, signing_key: await jwk() })).status).toBe(422);
    const ownerDevice = await device(owner);
    const friendDevice = await device(friend);
    const strangerDevice = await device(stranger);

    expect((await owner.call("PATCH", `/channels/${general.id}`, { encrypted: true })).status).toBe(200);
    // Plain text is refused; webhooks too.
    expect((await owner.call("POST", `/channels/${general.id}/messages`, { content: "plain" })).status).toBe(422);

    const devices = (await owner.call<{ id: string }[]>("GET", `/channels/${general.id}/devices`)).body.map((d) => d.id);
    expect(devices.sort()).toEqual([ownerDevice, friendDevice].sort());
    const session = crypto.randomUUID();
    const stored = await owner.call<{ stored: number }>("POST", `/channels/${general.id}/keys`, {
      device: ownerDevice,
      shares: [
        { session, device_id: ownerDevice, wrapped: "AAAA" },
        { session, device_id: friendDevice, wrapped: "BBBB" },
        { session, device_id: strangerDevice, wrapped: "CCCC" },
      ],
    });
    expect(stored.body.stored).toBe(2);

    const envelope = { v: 1, s: session, n: 0, d: Number(ownerDevice), iv: "aXZpdml2aXZpdml2", ct: "Y2lwaGVy", sig: "c2ln" };
    // Someone else's device can't be named as the sender.
    expect((await friend.call("POST", `/channels/${general.id}/messages`, { envelope })).status).toBe(422);
    const sent = await owner.call<Message & { encrypted: boolean; envelope: unknown }>("POST", `/channels/${general.id}/messages`, { envelope, mentions: [String(friend.id)] });
    expect(sent.body).toMatchObject({ encrypted: true, envelope, content: "", text: "" });
    const seen = (await friend.call<{ messages: (Message & { envelope: unknown; mentions_me: boolean })[] }>("GET", `/channels/${general.id}/messages`)).body.messages.filter(noSystem);
    expect(seen.at(-1)).toMatchObject({ envelope, mentions_me: true });

    const mine = (await friend.call<{ session: string; wrapped: string; from_device: { id: string } }[]>("GET", `/channels/${general.id}/keys?device=${friendDevice}&sessions=${session}`)).body;
    expect(mine).toEqual([expect.objectContaining({ session, wrapped: "BBBB", from_device: expect.objectContaining({ id: ownerDevice }) })]);

    // A new device asks; the owner's device, which holds the session, sees the request.
    const friendPhone = await device(friend);
    await friend.call("POST", `/channels/${general.id}/keys/requests`, { device: friendPhone, sessions: [session] });
    const asked = (await owner.call<{ session: string; device: { id: string } }[]>("GET", `/keys/requests?device=${ownerDevice}`)).body;
    expect(asked).toEqual([expect.objectContaining({ session, device: expect.objectContaining({ id: friendPhone }) })]);

    // The group's Group says the channel is encrypted; the Note other instances get carries no envelope.
    const note = await (await worker.fetch((sent.body as unknown as { uri: string }).uri, AP)).json<Record<string, unknown>>();
    expect(note).toMatchObject({ "harmony:encrypted": true, content: "<p>🔒 Encrypted message</p>" });
    expect(JSON.stringify(note)).not.toContain("Y2lwaGVy");
  });
});

describe("Harmony's reactions and direct messages", () => {
  it("counts an EmojiReact on a post here as a favourite, and its Undo takes it back", async () => {
    const author = await person("reactee");
    const token = await mastodonToken(author.id);
    const status = await (
      await worker.fetch(`${MASTODON}/api/v1/statuses`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ status: "react to me" }) })
    ).json<{ id: string; uri: string }>();
    const fan = await remotePerson("harmony.test", "reactor");
    await cacheActor(fan);
    const signer = { key: fan.key, keyId: fan.keyId };
    // As Harmony sends it: EmojiReact bound to litepub's namespace.
    const context = ["https://www.w3.org/ns/activitystreams", { toot: "http://joinmastodon.org/ns#", Emoji: "toot:Emoji", litepub: "http://litepub.social/ns#", EmojiReact: "litepub:EmojiReact" }];
    const react = { "@context": context, id: "https://harmony.test/reactions/1", type: "EmojiReact", actor: fan.apId, object: status.uri, content: "🎉" };
    expect((await deliver("/inbox", react, signer)).status).toBe(202);
    const count = async () =>
      (await (await worker.fetch(`${MASTODON}/api/v1/statuses/${status.id}`, { headers: { authorization: `Bearer ${token}` } })).json<{ favourites_count: number }>()).favourites_count;
    expect(await count()).toBe(1);
    const { "@context": _c, ...inner } = react;
    await deliver("/inbox", { "@context": context, id: "https://harmony.test/reactions/1/undo", type: "Undo", actor: fan.apId, object: inner }, signer);
    expect(await count()).toBe(0);
  });

  it("takes a Harmony direct message (a reply in a conversation) as a direct post", async () => {
    const me = await person("dmtarget");
    const token = await mastodonToken(me.id);
    const sender = await remotePerson("harmony.test", "dmsender");
    await cacheActor(sender);
    // A conversation palm started; Harmony's answer replies to it. (A first message is stored by a
    // queued job that checks its signature through Fedify, which needs the network these tests lack.)
    const started = await (
      await worker.fetch(`${MASTODON}/api/v1/statuses`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ status: "@dmsender@harmony.test hi", visibility: "direct" }),
      })
    ).json<{ uri: string }>();
    const note = {
      id: "https://harmony.test/messages/dm-1",
      type: "Note",
      attributedTo: sender.apId,
      to: ["https://palm.test/users/dmtarget"],
      content: "<p>Hello from Harmony</p>",
      contentMap: { en: "<p>Hello from Harmony</p>" },
      directMessage: true,
      inReplyTo: started.uri,
      conversation: "tag:harmony.test,2026:conversation-1",
      tag: [{ type: "Mention", href: "https://palm.test/users/dmtarget", name: "@dmtarget@palm.test" }],
      published: new Date().toISOString(),
    };
    const create = { "@context": "https://www.w3.org/ns/activitystreams", id: `${note.id}/activity`, type: "Create", actor: sender.apId, to: note.to, object: note };
    expect((await deliver("/inbox", create, { key: sender.key, keyId: sender.keyId })).status).toBe(202);
    // A new post is stored by a queued job: wait for it.
    type Convo = { last_status: { content: string; visibility: string } | null };
    let convos: Convo[] = [];
    for (let deadline = Date.now() + 5000; !convos[0]?.last_status?.content.includes("Harmony") && Date.now() < deadline; await new Promise((r) => setTimeout(r, 100))) {
      convos = await (await worker.fetch(`${MASTODON}/api/v1/conversations`, { headers: { authorization: `Bearer ${token}` } })).json<Convo[]>();
    }
    expect(convos[0]?.last_status).toMatchObject({ visibility: "direct" });
    expect(convos[0]!.last_status!.content).toContain("Hello from Harmony");
  });
});

describe("chat: notices and stickers", () => {
  const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYPj/HwADAgH/eL9GtQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
  interface Noted extends Message {
    uri: string;
    system: { type: string; subject: { acct: string } | null; actor: { acct: string } | null } | null;
    attachments: { url: string; sticker: { name: string; description: string } | null }[];
  }

  it("posts join, leave and removal notices in a group here, and sends them as the Group's, as Harmony does", async () => {
    const owner = await person("noticeowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Notices", public: true })).body;
    const general = server.channels[0]!;
    const friend = await person("noticefriend");
    await friend.call("POST", "/join", { query: server.handle });
    await friend.call("POST", `/servers/${server.id}/leave`);
    const path = new URL(server.url).pathname + "/inbox";
    const fay = await remotePerson("harmony.test", "fay");
    await deliver(path, { id: "https://harmony.test/joins/n1", type: "Join", actor: fay.apId, object: server.url }, { key: fay.key, keyId: fay.keyId });
    await owner.call("POST", `/servers/${server.id}/members/${fay.id}`, { action: "kick" });

    const messages = (await owner.call<{ messages: Noted[] }>("GET", `/channels/${general.id}/messages`)).body.messages;
    expect(messages.map((m) => [m.system?.type, m.system?.subject?.acct, m.system?.actor?.acct ?? null])).toEqual([
      ["member_join", "noticefriend", null],
      ["member_leave", "noticefriend", null],
      ["member_join", "fay@harmony.test", null],
      ["member_kick", "fay@harmony.test", "noticeowner"],
    ]);
    const note = await (await worker.fetch(messages[2]!.uri, AP)).json<Record<string, unknown>>();
    expect(note).toMatchObject({
      attributedTo: server.url,
      content: "<p>fay joined the server</p>",
      "harmony:system": { type: "member_join", subject: fay.apId },
    });
  });

  it("sends a sticker as Harmony's two message parts and reads one from a Harmony host", async () => {
    const owner = await person("stickerowner");
    const server = (await owner.call<Server>("POST", "/servers", { name: "Stickers", public: true })).body;
    const general = server.channels[0]!;
    const token = await mastodonToken(owner.id);
    const form = new FormData();
    form.append("file", new File([PIXEL], "wave.png", { type: "image/png" }));
    const media = await (await worker.fetch(`${MASTODON}/api/v2/media`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: form })).json<{ id: string }>();
    expect((await owner.call("POST", `/servers/${server.id}/stickers`, { name: "Wave", media_id: media.id })).status).toBe(422);
    const sticker = (await owner.call<{ id: string; url: string }>("POST", `/servers/${server.id}/stickers`, { name: "Wave", description: "A hand waving", media_id: media.id })).body;
    const sent = (await owner.call<Noted>("POST", `/channels/${general.id}/messages`, { content: "", sticker_id: sticker.id })).body;
    expect(sent.attachments).toEqual([expect.objectContaining({ url: sticker.url, sticker: { name: "Wave", description: "A hand waving" } })]);
    const note = await (await worker.fetch(sent.uri, AP)).json<{ "harmony:rawContent": Record<string, unknown>[]; attachment: Record<string, unknown>[] }>();
    expect(note["harmony:rawContent"]).toEqual([
      expect.objectContaining({ type: "sticker", url: sticker.url, name: "Wave", description: "A hand waving" }),
      expect.objectContaining({ type: "file", fileType: "image", url: sticker.url, altText: "A hand waving" }),
    ]);
    expect(note.attachment).toEqual([expect.objectContaining({ type: "Document", name: "A hand waving" })]);

    // From a Harmony host: the sticker part and its image as one sticker.
    const host = await remotePerson("harmony.test", "stickergroup");
    const uuid = crypto.randomUUID();
    const groupId = `https://harmony.test/servers/${uuid}`;
    await db.prepare("UPDATE remote_keys SET key_id = ?, owner = ? WHERE owner = ?").bind(`${groupId}#main-key`, groupId, host.apId).run();
    const now = Math.floor(Date.now() / 1000);
    const serverId = (await db
      .prepare("INSERT INTO chat_servers (uuid, ap_id, local, domain, slug, name, inbox, created_at, updated_at) VALUES (?, ?, 0, 'harmony.test', 'stk', 'Stk', ?, ?, ?) RETURNING id")
      .bind(uuid, groupId, `${groupId}/inbox`, now, now)
      .first<{ id: number }>())!.id;
    const channelUrl = `${groupId}/channels/${crypto.randomUUID()}`;
    const channelId = (await db.prepare("INSERT INTO chat_channels (server_id, uuid, ap_id, name, created_at) VALUES (?, ?, ?, 'general', ?) RETURNING id").bind(serverId, channelUrl.split("/").at(-1), channelUrl, now).first<{ id: number }>())!.id;
    await db.prepare("INSERT INTO chat_members (server_id, account_id, role, state, joined_at) VALUES (?, ?, 'member', 'active', ?)").bind(serverId, owner.id, now).run();
    const gil = await remotePerson("harmony.test", "gil");
    const url = "https://harmony.test/storage/stickers/server/x/cat.png";
    const inner = {
      type: "Create",
      actor: gil.apId,
      object: {
        type: "Note",
        id: "https://harmony.test/messages/stk1",
        attributedTo: gil.apId,
        content: "",
        context: channelUrl,
        "harmony:serverId": uuid,
        "harmony:rawContent": [
          { type: "sticker", id: "s-1", url, name: "Cat wave", description: "A cat waving", width: 160, height: 120, mimeType: "image/png" },
          { type: "file", fileType: "image", url, fileName: "Cat wave", altText: "A cat waving", stickerId: "s-1" },
        ],
        attachment: [{ type: "Document", mediaType: "image/png", url, name: "A cat waving" }],
      },
    };
    await deliver(`/servers/${uuid}/inbox`, { id: `${groupId}/relays/stk`, type: "Announce", actor: groupId, object: inner }, { key: host.key, keyId: `${groupId}#main-key` });
    const got = (await owner.call<{ messages: Noted[] }>("GET", `/channels/${channelId}/messages`)).body.messages;
    expect(got.map((m) => m.attachments)).toEqual([[expect.objectContaining({ url, sticker: { name: "Cat wave", description: "A cat waving" } })]]);

    // A notice from the Group: kept as one.
    await deliver(
      `/servers/${uuid}/inbox`,
      { type: "Create", actor: groupId, object: { type: "Note", id: "https://harmony.test/messages/n9", attributedTo: groupId, content: "Gil joined the server", context: channelUrl, "harmony:serverId": uuid, "harmony:system": { type: "member_join", subject: gil.apId } } },
      { key: host.key, keyId: `${groupId}#main-key` },
    );
    const after = (await owner.call<{ messages: Noted[] }>("GET", `/channels/${channelId}/messages`)).body.messages;
    expect(after.at(-1)?.system).toMatchObject({ type: "member_join", subject: { acct: "gil@harmony.test" } });
  });
});

describe("emoji reactions on posts", () => {
  it("keeps reactions beside favourites, shows them as Pleroma's emoji_reactions, and takes them from the Pleroma API", async () => {
    const author = await person("reactauthor");
    const fanHere = await person("reactfan");
    const token = await mastodonToken(author.id);
    const fanToken = await mastodonToken(fanHere.id);
    const status = await (
      await worker.fetch(`${MASTODON}/api/v1/statuses`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ status: "react" }) })
    ).json<{ id: string; uri: string }>();
    const fan = await remotePerson("misskey.test", "mk");
    await cacheActor(fan);
    const like = { "@context": "https://www.w3.org/ns/activitystreams", id: "https://misskey.test/likes/1", type: "Like", actor: fan.apId, object: status.uri, content: "🎉", _misskey_reaction: "🎉" };
    expect((await deliver("/inbox", like, { key: fan.key, keyId: fan.keyId })).status).toBe(202);
    const put = await worker.fetch(`${MASTODON}/api/v1/pleroma/statuses/${status.id}/reactions/${encodeURIComponent("🎉")}`, { method: "PUT", headers: { authorization: `Bearer ${fanToken}` } });
    expect(put.status).toBe(200);
    type R = { favourites_count: number; pleroma: { emoji_reactions: { name: string; count: number; me: boolean }[] } };
    const seen = await put.json<R>();
    expect(seen.pleroma.emoji_reactions).toEqual([{ name: "🎉", count: 2, me: true }]);
    expect(seen.favourites_count).toBe(1);
    await worker.fetch(`${MASTODON}/api/v1/pleroma/statuses/${status.id}/reactions/${encodeURIComponent("🎉")}`, { method: "DELETE", headers: { authorization: `Bearer ${fanToken}` } });
    await deliver("/inbox", { "@context": "https://www.w3.org/ns/activitystreams", id: "https://misskey.test/likes/1/undo", type: "Undo", actor: fan.apId, object: { id: like.id, type: "Like", actor: fan.apId, object: status.uri } }, { key: fan.key, keyId: fan.keyId });
    const after = await (await worker.fetch(`${MASTODON}/api/v1/statuses/${status.id}`, { headers: { authorization: `Bearer ${token}` } })).json<R>();
    expect(after.pleroma.emoji_reactions).toEqual([]);
    expect(after.favourites_count).toBe(0);
  });
});
