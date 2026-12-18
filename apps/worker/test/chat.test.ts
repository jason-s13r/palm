import { describe, expect, it } from "vitest";
import { createAccount, db, giveKeys, MASTODON, mastodonToken, worker } from "./helpers.ts";

const SITE = "https://palm.test";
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
  return { id, apId, key: pair.privateKey, keyId: `${apId}#main-key` };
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
    expect(messages.body.messages.map((m) => [m.text, m.deleted])).toEqual([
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

    const messages = (await owner.call<{ messages: Message[] }>("GET", `/channels/${general.id}/messages`)).body.messages;
    expect(messages.map((m) => [m.account?.acct, m.text, m.reactions.map((r) => r.emoji)])).toEqual([["ann@harmony.test", "Hi from Harmony", ["🎉"]]]);

    await deliver(path, { type: "Undo", actor: ann.apId, object: { id: "https://harmony.test/likes/1", type: "Like" } }, signer);
    await deliver(path, { type: "Delete", actor: "https://harmony.test/servers/x", object: note.id }, signer);
    const after = (await owner.call<{ messages: Message[] }>("GET", `/channels/${general.id}/messages`)).body.messages;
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
    expect((await me.call<{ messages: Message[] }>("GET", `/channels/${channelId}/messages`)).body.messages).toEqual([]);
    expect((await deliver(`/servers/${uuid}/inbox`, relay, groupSigner)).status).toBe(202);
    const messages = (await me.call<{ messages: Message[] }>("GET", `/channels/${channelId}/messages`)).body.messages;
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
    expect(seenByPal.body.messages[0]!.mentions_me).toBe(true);

    // Pins: admins only.
    expect((await pal.call("POST", `/messages/${sent.body.id}/pin`)).status).toBe(403);
    expect((await owner.call<Message & { pinned_at: string | null }>("POST", `/messages/${sent.body.id}/pin`)).body.pinned_at).not.toBeNull();
    expect((await pal.call<{ messages: Message[] }>("GET", `/channels/${channel}/pins`)).body.messages.map((m) => m.id)).toEqual([sent.body.id]);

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

    const messages = (await owner.call<{ messages: (Message & { webhook: boolean; account: { display_name: string } })[] }>("GET", `/channels/${channel}/messages`)).body.messages;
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
    const inThread = (await owner.call<{ messages: Full[] }>("GET", `/threads/${thread.body.id}/messages`)).body.messages;
    expect(inThread.map((m) => m.text)).toEqual(["Beach?", "Or the bush"]);
    const inChannel = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general}/messages`)).body.messages;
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
    await friend.call("POST", `/messages/${poll.id}/votes`, { choices: [1] });
    // Voting again replaces the vote.
    const changed = (await friend.call<Full>("POST", `/messages/${poll.id}/votes`, { choices: [2] })).body;
    expect(changed.poll).toMatchObject({ voters: 1, voted: [2] });
    await owner.call("POST", `/messages/${poll.id}/votes`, { choices: [2] });
    const seen = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general}/messages`)).body.messages[0]!;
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
    expect((await friend.call<{ messages: Message[] }>("GET", `/channels/${mods.id}/messages`)).body.messages.map((m) => m.text)).toEqual(["Secret plans"]);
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
    const counted = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general.id}/messages`)).body.messages[0]!;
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
    const top = (await owner.call<{ messages: Full[] }>("GET", `/channels/${general.id}/messages`)).body.messages;
    expect(top.map((m) => [m.text, m.thread?.name, m.thread?.count])).toEqual([["Tea or coffee?", "Brewing", 1]]);
  });
});
