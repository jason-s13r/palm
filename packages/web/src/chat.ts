import { escapeHtml, markdownToHtml, mentionsIn, urls, type RequestContext } from "@palm/core";
import {
  accountById,
  accountsByIds,
  addChatMember,
  addChatReaction,
  banFromChat,
  chatChannelById,
  chatChannelsOf,
  chatInvite,
  chatInvitesOf,
  chatMember,
  chatMemberHosts,
  chatMembers,
  chatMentionedIds,
  chatWebhooksOf,
  createChatWebhook,
  deleteChatWebhook,
  chatWebhook,
  chatPins,
  setChatMentions,
  setChatPinned,
  accountByHandle,
  chatMessageById,
  chatMessagesByIds,
  chatMessagesIn,
  chatReactionsFor,
  chatServerById,
  chatServerByUuid,
  chatServersOf,
  chatSlugTaken,
  chatUnread,
  createChatChannel,
  createChatInvite,
  createChatMessage,
  createLocalChatServer,
  deleteChatMessage,
  deleteChatServer,
  editChatMessage,
  emitChatEvent,
  inviteUsable,
  isBannedFromChat,
  lastChatMessages,
  markChatRead,
  mediaById,
  publicChatServers,
  removeChatChannel,
  removeChatMember,
  removeChatReaction,
  revokeChatInvite,
  setChatMemberRole,
  unbanFromChat,
  updateChatChannel,
  updateChatServer,
  useChatInvite,
  type Account,
  type ChatAttachment,
  type ChatChannel,
  type ChatMember,
  type ChatMessage,
  type ChatServer,
} from "@palm/db";
import { Hono, type Context } from "hono";

/**
 * Chat in palm's own API, /api/palm/v1/chat: the servers someone is in,
 * their channels and messages, and running servers hosted here. Servers on
 * other instances (Harmony's or another palm's) are joined by handle, URL or
 * invite link, and work the same way; federation is in @palm/federation's
 * chat.ts, reached through the queue.
 *
 *   GET    /chat                                  → { servers: [server] }
 *   POST   /chat/servers { name, slug?, description?, public? }
 *   GET    /chat/servers/:id                      → server, members, invites (for admins)
 *   GET    /chat/servers/uuid/:uuid               → server
 *   PATCH  /chat/servers/:id { name?, description?, public?, icon_url? }
 *   DELETE /chat/servers/:id                      (owner; a server here)
 *   POST   /chat/servers/:id/leave
 *   POST   /chat/servers/:id/channels { name, kind?, topic? }
 *   PATCH  /chat/channels/:id { name?, topic?, position? }
 *   DELETE /chat/channels/:id
 *   GET    /chat/channels/:id/messages?before=&after=&limit=  → { messages } (oldest first)
 *   POST   /chat/channels/:id/messages { content, reply_to?, media_ids? }
 *   POST   /chat/channels/:id/read { last_id }
 *   PATCH  /chat/messages/:id { content }
 *   DELETE /chat/messages/:id
 *   POST   /chat/messages/:id/reactions { emoji }    DELETE …/reactions?emoji=
 *   POST   /chat/servers/:id/invites { max_uses?, expires_in? }   DELETE /chat/invites/:code
 *   GET    /chat/invites/:code                     → a preview, for invite links here
 *   POST   /chat/join { query }                    → server (a handle, URL, or invite link)
 *   POST   /chat/servers/:id/members/:account { action: kick|ban|unban|admin|member }
 *   GET    /chat/directory                         → public servers here
 */

type Env = { Bindings: RequestContext; Variables: { account: Account; scopes: string[] } };
type C = Context<Env>;

export const chatApi = new Hono<Env>();

const error = (c: C, status: 400 | 403 | 404 | 409 | 422, message: string) => c.json({ error: message }, status);
const body = async <T>(c: C): Promise<Partial<T>> => (await c.req.json<Partial<T>>().catch(() => ({}))) ?? {};
const num = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);
const iso = (s: number | null) => (s ? new Date(s * 1000).toISOString() : null);

const MAX_MESSAGE = 4000;
const MAX_SERVERS = 100;

// --- views ----------------------------------------------------------------------

function accountView(ctx: RequestContext, a: Account) {
  const local = a.apId === null;
  const uri = a.apId ?? urls.user(a.domain, a.username);
  return {
    id: String(a.id),
    username: a.username,
    acct: local ? a.username : `${a.username}@${a.domain}`,
    display_name: a.displayName || a.username,
    avatar: (a.avatarUrl ? (local ? a.avatarUrl : urls.proxy(ctx.domain.domain, a.avatarUrl)) : null) ?? urls.avatar(ctx.host, uri),
    url: local ? `https://${a.domain}/@${a.username}` : (a.profileUrl ?? uri),
  };
}

const channelView = (ch: ChatChannel, extra: { unread?: number; mentions?: number; last_read_id?: number; last?: unknown } = {}) => ({
  id: String(ch.id),
  server_id: String(ch.serverId),
  name: ch.name,
  kind: ch.kind,
  topic: ch.topic,
  category_id: ch.categoryId ? String(ch.categoryId) : null,
  position: ch.position,
  url: ch.apId,
  ...("unread" in extra ? { unread: extra.unread ?? 0, mentions: extra.mentions ?? 0, last_read_id: String(extra.last_read_id ?? 0) } : {}),
  ...("last" in extra ? { last_message: extra.last ?? null } : {}),
});

function serverView(server: ChatServer, member: ChatMember | null) {
  return {
    id: String(server.id),
    uuid: server.uuid,
    url: server.apId,
    local: server.local,
    domain: server.domain,
    handle: `${server.slug}@${server.domain}`,
    name: server.name,
    description: server.description,
    icon: server.iconUrl,
    public: server.public,
    member_count: server.memberCount,
    role: member?.role ?? null,
    state: member?.state ?? null,
    can_manage: !!member && member.state === "active" && server.local && (member.role === "owner" || member.role === "admin"),
  };
}

async function messageViews(c: C, messages: ChatMessage[]) {
  const ctx = c.env;
  const db = ctx.bindings.DB;
  const me = c.get("account");
  const replyIds = messages.map((m) => m.replyTo).filter((id): id is number => id !== null);
  const replies = await chatMessagesByIds(db, replyIds);
  const authors = await accountsByIds(db, [...new Set([...messages.map((m) => m.accountId), ...[...replies.values()].map((r) => r.accountId)])]);
  const reactions = await chatReactionsFor(db, messages.map((m) => m.id), me.id);
  const mentioned = await chatMentionedIds(db, messages.map((m) => m.id));
  return messages.map((m) => {
    const author = authors.get(m.accountId);
    const reply = m.replyTo ? replies.get(m.replyTo) : undefined;
    const replyAuthor = reply ? authors.get(reply.accountId) : undefined;
    const shown = author ? accountView(ctx, author) : null;
    return {
      id: String(m.id),
      channel_id: String(m.channelId),
      server_id: String(m.serverId),
      uri: m.apId,
      // A webhook's message shows under the name and picture its sender gave.
      account: shown && m.authorName ? { ...shown, display_name: m.authorName, avatar: m.authorAvatar ?? shown.avatar } : shown,
      webhook: m.webhookId !== null || m.authorName !== null,
      content: m.deleted ? "" : m.contentHtml,
      text: m.deleted ? "" : m.source,
      attachments: m.deleted ? [] : m.attachments.map((a) => ({ url: a.url, type: a.mediaType, description: a.name, width: a.width ?? null, height: a.height ?? null })),
      reply_to: reply
        ? {
            id: String(reply.id),
            account: replyAuthor ? { acct: accountView(ctx, replyAuthor).acct, display_name: replyAuthor.displayName || replyAuthor.username } : null,
            text: reply.deleted ? "" : reply.source.slice(0, 140),
            deleted: reply.deleted,
          }
        : null,
      reactions: reactions.get(m.id) ?? [],
      mentions_me: mentioned.get(m.id)?.includes(me.id) ?? false,
      pinned_at: iso(m.pinnedAt),
      created_at: iso(m.createdAt),
      edited_at: iso(m.editedAt),
      deleted: m.deleted,
      mine: m.accountId === me.id,
    };
  });
}

/** The server, if the signed-in person may see it, with their membership. */
async function seen(c: C, id: number | null): Promise<{ server: ChatServer; member: ChatMember | null } | null> {
  if (id === null) return null;
  const db = c.env.bindings.DB;
  const server = await chatServerById(db, id);
  if (!server) return null;
  const member = await chatMember(db, server.id, c.get("account").id);
  if (!member && !(server.local && server.public)) return null;
  return { server, member };
}

const active = (m: ChatMember | null): m is ChatMember => m?.state === "active";
const manages = (server: ChatServer, m: ChatMember | null) => server.local && active(m) && (m.role === "owner" || m.role === "admin");

/** A text channel the signed-in person can write in. */
async function writable(c: C, channelId: number | null) {
  if (channelId === null) return null;
  const db = c.env.bindings.DB;
  const channel = await chatChannelById(db, channelId);
  if (!channel || channel.removed || channel.kind !== "text") return null;
  const found = await seen(c, channel.serverId);
  if (!found || !active(found.member)) return null;
  return { channel, ...found };
}

const changed = (c: C, serverId: number, type: string, extra: { channelId?: number; messageId?: number } = {}) =>
  emitChatEvent(c.env.bindings.DB, { serverId, type, ...extra });

/**
 * A message's text as HTML: Markdown, as Harmony writes it, with @mentions of
 * people palm knows linked to them. Returns the people mentioned too.
 */
async function render(c: C, source: string): Promise<{ html: string; mentioned: Account[] }> {
  const db = c.env.bindings.DB;
  const domain = c.env.domain.domain;
  const links = new Map<string, string>();
  const mentioned: Account[] = [];
  for (const handle of mentionsIn(source).slice(0, 20)) {
    const [name, host] = handle.split("@");
    const account = await accountByHandle(db, name!, (host ?? domain).toLowerCase()).catch(() => null);
    if (!account || account.deleted || (host === undefined && account.apId)) continue;
    mentioned.push(account);
    links.set(handle.toLowerCase(), account.apId ? (account.profileUrl ?? account.apId) : `https://${domain}/@${account.username}`);
  }
  if (!source.trim()) return { html: "", mentioned };
  // Mentions are linked in the text between tags, outside links and code.
  let inside = 0;
  const html = markdownToHtml(source)
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(a|code|pre)\b/i.test(part)) inside++;
        else if (/^<\/(a|code|pre)>/i.test(part)) inside = Math.max(0, inside - 1);
        return part;
      }
      if (inside) return part;
      return part.replace(/(^|[^\w@])@([\w.-]+(?:@[\w.-]+\.\w+)?)/g, (match, before: string, handle: string) => {
        const url = links.get(handle.toLowerCase());
        if (!url) return match;
        return `${before}<span class="h-card"><a href="${escapeHtml(url)}" class="u-url mention" rel="nofollow noopener" target="_blank">@<span>${escapeHtml(handle.split("@")[0]!)}</span></a></span>`;
      });
    })
    .join("");
  return { html, mentioned };
}

const sluggify = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30) || "chat";

// --- the list ---------------------------------------------------------------------

chatApi.get("/", async (c) => {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const mine = await chatServersOf(db, me.id);
  const channelsBy = new Map<number, ChatChannel[]>();
  for (const { server } of mine) channelsBy.set(server.id, await chatChannelsOf(db, server.id));
  const textIds = [...channelsBy.values()].flat().filter((ch) => ch.kind === "text").map((ch) => ch.id);
  const [unread, last] = await Promise.all([chatUnread(db, me.id, textIds), lastChatMessages(db, textIds)]);
  const lastViews = new Map((await messageViews(c, [...last.values()])).map((v) => [v.channel_id, v]));
  return c.json({
    servers: mine.map(({ server, member }) => ({
      ...serverView(server, member),
      channels: (channelsBy.get(server.id) ?? []).map((ch) =>
        ch.kind === "text" ? channelView(ch, { unread: unread.get(ch.id)?.unread ?? 0, mentions: unread.get(ch.id)?.mentions ?? 0, last_read_id: unread.get(ch.id)?.lastReadId ?? 0, last: lastViews.get(String(ch.id)) ?? null }) : channelView(ch),
      ),
    })),
  });
});

chatApi.get("/directory", async (c) => {
  const servers = await publicChatServers(c.env.bindings.DB, c.env.domain.domain);
  return c.json({ servers: servers.map((s) => serverView(s, null)) });
});

// --- servers ----------------------------------------------------------------------

chatApi.post("/servers", async (c) => {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const input = await body<{ name: string; slug: string; description: string; public: boolean }>(c);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : "";
  if (!name) return error(c, 422, "A group needs a name");
  if ((await chatServersOf(db, me.id)).length >= MAX_SERVERS) return error(c, 422, `You can be in up to ${MAX_SERVERS} groups`);
  let slug = typeof input.slug === "string" && input.slug.trim() ? input.slug.trim().toLowerCase() : sluggify(name);
  if (!/^[a-z0-9_]{1,30}$/.test(slug)) return error(c, 422, "The handle can have letters, numbers and underscores (up to 30)");
  if (typeof input.slug !== "string" || !input.slug.trim()) {
    const base = slug;
    for (let i = 2; (await chatSlugTaken(db, c.env.domain.domain, slug)) && i < 50; i++) slug = `${base.slice(0, 27)}_${i}`;
  }
  if (await chatSlugTaken(db, c.env.domain.domain, slug)) return error(c, 409, "That handle is taken");
  const server = await createLocalChatServer(db, {
    domain: c.env.domain.domain,
    ownerId: me.id,
    name,
    slug,
    description: typeof input.description === "string" ? input.description.trim().slice(0, 1000) || null : null,
    public: input.public === true,
  });
  return c.json(await fullServer(c, server.id));
});

async function fullServer(c: C, id: number) {
  const db = c.env.bindings.DB;
  const found = (await seen(c, id))!;
  const { server, member } = found;
  const channels = await chatChannelsOf(db, server.id);
  const members = await chatMembers(db, server.id, 200);
  const owners = await accountsByIds(db, members.map((m) => m.accountId));
  return {
    ...serverView(server, member),
    channels: channels.map((ch) => channelView(ch)),
    members: members.map((m) => ({ account: owners.get(m.accountId) ? accountView(c.env, owners.get(m.accountId)!) : null, role: m.role, joined_at: iso(m.joinedAt) })),
    invites: manages(server, member)
      ? (await chatInvitesOf(db, server.id)).filter(inviteUsable).map((i) => ({
          code: i.code,
          url: `https://${server.domain}/chat/invite/${i.code}`,
          uses: i.uses,
          max_uses: i.maxUses,
          expires_at: iso(i.expiresAt),
        }))
      : [],
  };
}

chatApi.get("/servers/uuid/:uuid", async (c) => {
  const server = await chatServerByUuid(c.env.bindings.DB, c.req.param("uuid"), c.env.domain.domain);
  if (!server || !(await seen(c, server.id))) return error(c, 404, "There's no such group here");
  return c.json(await fullServer(c, server.id));
});

chatApi.get("/servers/:id", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  return c.json(await fullServer(c, found.server.id));
});

chatApi.patch("/servers/:id", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  if (!manages(found.server, found.member)) return error(c, 403, "Only the group's admins can change it");
  const input = await body<{ name: string; description: string | null; public: boolean; icon_url: string | null }>(c);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : undefined;
  if (name === "") return error(c, 422, "A group needs a name");
  const icon = input.icon_url === null ? null : typeof input.icon_url === "string" && /^https:\/\//.test(input.icon_url) ? input.icon_url : undefined;
  await updateChatServer(c.env.bindings.DB, found.server.id, {
    name,
    description: input.description === null ? null : typeof input.description === "string" ? input.description.trim().slice(0, 1000) : undefined,
    public: typeof input.public === "boolean" ? input.public : undefined,
    iconUrl: icon,
  });
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(await fullServer(c, found.server.id));
});

chatApi.delete("/servers/:id", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  if (!found.server.local || found.member?.role !== "owner") return error(c, 403, "Only the owner can delete a group");
  const hosts = await chatMemberHosts(db, found.server.id);
  const memberIds = (await chatMembers(db, found.server.id, 1000)).flatMap((m) => (m.apId ? [m.apId] : []));
  await changed(c, found.server.id, "server_deleted");
  await deleteChatServer(db, found.server.id);
  if (hosts.length) c.env.activities.enqueue({ kind: "chat_server_deleted", apId: found.server.apId, ownerId: c.get("account").id, hosts, memberIds });
  return c.body(null, 204);
});

chatApi.post("/servers/:id/leave", async (c) => {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const found = await seen(c, num(c.req.param("id")));
  if (!found?.member) return error(c, 404, "You're not in that group");
  if (found.member.role === "owner" && found.server.local) return error(c, 422, "The owner can't leave; delete the group or make someone else owner first");
  await removeChatMember(db, found.server.id, me.id);
  if (!found.server.local) c.env.activities.sendNow({ kind: "chat_leave", serverId: found.server.id, accountId: me.id });
  await changed(c, found.server.id, "membership");
  return c.body(null, 204);
});

// --- joining ----------------------------------------------------------------------

chatApi.post("/join", async (c) => {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const input = await body<{ query: string }>(c);
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query) return error(c, 422, "Paste an invite link, a group's address or its handle (name@host)");
  if ((await chatServersOf(db, me.id)).length >= MAX_SERVERS) return error(c, 422, `You can be in up to ${MAX_SERVERS} groups`);
  const found = await c.env.activities.resolveChatServer(query, me.id).catch(() => null);
  if (!found) return error(c, 404, "palm couldn't find a chat group there");
  const server = (await chatServerById(db, found.serverId))!;
  const existing = await chatMember(db, server.id, me.id);
  if (existing?.state === "active") return c.json(await fullServer(c, server.id));
  if (server.local) {
    if (await isBannedFromChat(db, server.id, me.id)) return error(c, 403, "You can't join that group");
    const allowed = server.public || (found.invite !== null && (await useChatInvite(db, found.invite, server.id)));
    if (!allowed) return error(c, 403, "That group needs an invite");
    await addChatMember(db, server.id, me.id, "member", "active", null);
    await changed(c, server.id, "membership");
  } else {
    // Joined once the Group accepts; until then the server shows as waiting.
    const joinApId = `${urls.user(me.domain, me.username)}#chat-join/${crypto.randomUUID()}`;
    await addChatMember(db, server.id, me.id, "member", "pending", joinApId);
    c.env.activities.sendNow({ kind: "chat_join", serverId: server.id, accountId: me.id, invite: found.invite });
  }
  return c.json(await fullServer(c, server.id));
});

chatApi.get("/invites/:code", async (c) => {
  const db = c.env.bindings.DB;
  const invite = await chatInvite(db, c.req.param("code"));
  const server = invite ? await chatServerById(db, invite.serverId) : null;
  if (!invite || !server || !inviteUsable(invite)) return error(c, 404, "That invite has expired or doesn't exist");
  const member = await chatMember(db, server.id, c.get("account").id);
  return c.json({ code: invite.code, server: serverView(server, member) });
});

chatApi.post("/servers/:id/invites", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  if (!found.server.local || !active(found.member)) return error(c, 403, "Invites are made on the group's own instance");
  const input = await body<{ max_uses: number | null; expires_in: number | null }>(c);
  const maxUses = typeof input.max_uses === "number" && input.max_uses > 0 ? Math.min(Math.floor(input.max_uses), 1000) : null;
  const expiresIn = typeof input.expires_in === "number" && input.expires_in > 0 ? Math.min(Math.floor(input.expires_in), 30 * 86400) : 7 * 86400;
  const invite = await createChatInvite(c.env.bindings.DB, found.server.id, c.get("account").id, { maxUses, expiresAt: Math.floor(Date.now() / 1000) + expiresIn });
  return c.json({ code: invite.code, url: `https://${found.server.domain}/chat/invite/${invite.code}`, uses: 0, max_uses: invite.maxUses, expires_at: iso(invite.expiresAt) });
});

chatApi.delete("/invites/:code", async (c) => {
  const db = c.env.bindings.DB;
  const invite = await chatInvite(db, c.req.param("code"));
  const found = invite ? await seen(c, invite.serverId) : null;
  if (!invite || !found) return error(c, 404, "That invite doesn't exist");
  if (!manages(found.server, found.member) && invite.createdBy !== c.get("account").id) return error(c, 403, "Only admins can take back others' invites");
  await revokeChatInvite(db, invite.code);
  return c.body(null, 204);
});

chatApi.post("/servers/:id/members/:account", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  if (!manages(found.server, found.member)) return error(c, 403, "Only the group's admins can do that");
  const target = await accountById(db, num(c.req.param("account")) ?? -1);
  if (!target) return error(c, 404, "There's no such person");
  const theirs = await chatMember(db, found.server.id, target.id);
  if (theirs?.role === "owner") return error(c, 403, "The owner can't be removed");
  const input = await body<{ action: string }>(c);
  switch (input.action) {
    case "kick":
    case "ban":
      if (input.action === "ban") await banFromChat(db, found.server.id, target.id);
      else await removeChatMember(db, found.server.id, target.id);
      if (target.apId) c.env.activities.enqueue({ kind: "chat_member_removed", serverId: found.server.id, accountId: target.id, reason: input.action });
      break;
    case "unban":
      await unbanFromChat(db, found.server.id, target.id);
      break;
    case "admin":
    case "member":
      if (found.member?.role !== "owner") return error(c, 403, "Only the owner can choose admins");
      if (!theirs) return error(c, 404, "They're not in this group");
      await setChatMemberRole(db, found.server.id, target.id, input.action);
      break;
    default:
      return error(c, 422, "action must be kick, ban, unban, admin or member");
  }
  await changed(c, found.server.id, "membership");
  return c.json(await fullServer(c, found.server.id));
});

// --- channels ---------------------------------------------------------------------

const channelName = (v: unknown) =>
  typeof v === "string"
    ? v
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "-")
        .replace(/[^\p{L}\p{N}_-]+/gu, "")
        .slice(0, 50)
    : "";

chatApi.post("/servers/:id/channels", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  if (!manages(found.server, found.member)) return error(c, 403, "Only the group's admins can add channels");
  const input = await body<{ name: string; kind: string; topic: string }>(c);
  const kind = input.kind === "category" ? "category" : "text";
  const name = kind === "category" ? (typeof input.name === "string" ? input.name.trim().slice(0, 50) : "") : channelName(input.name);
  if (!name) return error(c, 422, "A channel needs a name");
  const db = c.env.bindings.DB;
  if ((await chatChannelsOf(db, found.server.id)).length >= 200) return error(c, 422, "A group can have up to 200 channels");
  const channel = await createChatChannel(db, found.server, { name, kind, topic: typeof input.topic === "string" ? input.topic.trim().slice(0, 300) || null : null });
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(channelView(channel));
});

async function managedChannel(c: C) {
  const channel = await chatChannelById(c.env.bindings.DB, num(c.req.param("id")) ?? -1);
  if (!channel || channel.removed) return null;
  const found = await seen(c, channel.serverId);
  if (!found || !manages(found.server, found.member)) return null;
  return { channel, ...found };
}

chatApi.patch("/channels/:id", async (c) => {
  const found = await managedChannel(c);
  if (!found) return error(c, 404, "There's no such channel you can change");
  const input = await body<{ name: string; topic: string | null; position: number }>(c);
  const name = input.name === undefined ? undefined : found.channel.kind === "category" ? String(input.name).trim().slice(0, 50) : channelName(input.name);
  if (name === "") return error(c, 422, "A channel needs a name");
  await updateChatChannel(c.env.bindings.DB, found.channel.id, {
    name,
    topic: input.topic === null ? null : typeof input.topic === "string" ? input.topic.trim().slice(0, 300) || null : undefined,
    position: typeof input.position === "number" ? Math.max(0, Math.floor(input.position)) : undefined,
  });
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(channelView((await chatChannelById(c.env.bindings.DB, found.channel.id))!));
});

chatApi.delete("/channels/:id", async (c) => {
  const found = await managedChannel(c);
  if (!found) return error(c, 404, "There's no such channel you can change");
  const text = (await chatChannelsOf(c.env.bindings.DB, found.server.id)).filter((ch) => ch.kind === "text");
  if (found.channel.kind === "text" && text.length <= 1) return error(c, 422, "A group keeps at least one channel");
  await removeChatChannel(c.env.bindings.DB, found.channel.id);
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.body(null, 204);
});

// --- messages ---------------------------------------------------------------------

chatApi.get("/channels/:id/messages", async (c) => {
  const db = c.env.bindings.DB;
  const channel = await chatChannelById(db, num(c.req.param("id")) ?? -1);
  if (!channel || channel.removed) return error(c, 404, "There's no such channel");
  if (!(await seen(c, channel.serverId))) return error(c, 404, "There's no such channel");
  const before = num(c.req.query("before")) ?? undefined;
  const after = num(c.req.query("after")) ?? undefined;
  const limit = num(c.req.query("limit")) ?? 50;
  const found = await chatMessagesIn(db, channel.id, { before, after, limit });
  const ordered = after !== undefined ? found : found.reverse();
  return c.json({ messages: await messageViews(c, ordered) });
});

async function attachmentsFrom(c: C, ids: unknown): Promise<ChatAttachment[] | null> {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || ids.length > 4) return null;
  const out: ChatAttachment[] = [];
  for (const id of ids) {
    const media = typeof id === "string" ? await mediaById(c.env.bindings.DB, id) : null;
    if (!media || media.accountId !== c.get("account").id) return null;
    out.push({ url: urls.media(c.env.domain.domain, media.file), mediaType: media.contentType, name: media.description, width: media.width, height: media.height });
  }
  return out;
}

chatApi.post("/channels/:id/messages", async (c) => {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const found = await writable(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "You can't write in that channel");
  const input = await body<{ content: string; reply_to: string; media_ids: string[] }>(c);
  const content = typeof input.content === "string" ? input.content.replace(/\s+$/, "").slice(0, MAX_MESSAGE) : "";
  const attachments = await attachmentsFrom(c, input.media_ids);
  if (attachments === null) return error(c, 422, "Those attachments can't be used");
  if (!content.trim() && !attachments.length) return error(c, 422, "A message needs some text or a picture");
  const reply = input.reply_to ? await chatMessageById(db, num(String(input.reply_to)) ?? -1) : null;
  const rendered = await render(c, content);
  const message = await createChatMessage(db, {
    apId: urls.chatMessage(me.domain, crypto.randomUUID()),
    serverId: found.server.id,
    channelId: found.channel.id,
    accountId: me.id,
    source: content,
    contentHtml: rendered.html,
    replyTo: reply && reply.channelId === found.channel.id ? reply.id : null,
    attachments,
  });
  if (rendered.mentioned.length) await setChatMentions(db, message!.id, rendered.mentioned.map((a) => a.id));
  await markChatRead(db, me.id, found.channel.id, message!.id);
  c.env.activities.sendNow({ kind: "chat_message", messageId: message!.id, action: "create" });
  await changed(c, found.server.id, "message", { channelId: found.channel.id, messageId: message!.id });
  return c.json((await messageViews(c, [message!]))[0]);
});

chatApi.post("/channels/:id/read", async (c) => {
  const db = c.env.bindings.DB;
  const channel = await chatChannelById(db, num(c.req.param("id")) ?? -1);
  if (!channel || !(await seen(c, channel.serverId))) return error(c, 404, "There's no such channel");
  const input = await body<{ last_id: string }>(c);
  const last = num(String(input.last_id ?? ""));
  if (last === null) return error(c, 422, "last_id is the newest message read");
  await markChatRead(db, c.get("account").id, channel.id, last);
  return c.body(null, 204);
});

async function ownMessage(c: C) {
  const db = c.env.bindings.DB;
  const message = await chatMessageById(db, num(c.req.param("id")) ?? -1);
  if (!message || message.deleted) return null;
  const found = await seen(c, message.serverId);
  if (!found || !active(found.member)) return null;
  return { message, ...found };
}

chatApi.patch("/messages/:id", async (c) => {
  const found = await ownMessage(c);
  if (!found || found.message.accountId !== c.get("account").id) return error(c, 404, "You can't edit that message");
  const input = await body<{ content: string }>(c);
  const content = typeof input.content === "string" ? input.content.replace(/\s+$/, "").slice(0, MAX_MESSAGE) : "";
  if (!content.trim() && !found.message.attachments.length) return error(c, 422, "A message needs some text");
  const rendered = await render(c, content);
  await editChatMessage(c.env.bindings.DB, found.message.id, content, rendered.html);
  await setChatMentions(c.env.bindings.DB, found.message.id, rendered.mentioned.map((a) => a.id));
  c.env.activities.sendNow({ kind: "chat_message", messageId: found.message.id, action: "update" });
  await changed(c, found.server.id, "message_updated", { channelId: found.message.channelId, messageId: found.message.id });
  return c.json((await messageViews(c, [(await chatMessageById(c.env.bindings.DB, found.message.id))!]))[0]);
});

chatApi.delete("/messages/:id", async (c) => {
  const found = await ownMessage(c);
  if (!found) return error(c, 404, "You can't delete that message");
  const mine = found.message.accountId === c.get("account").id;
  if (!mine && !manages(found.server, found.member)) return error(c, 403, "Only its author or the group's admins can delete a message");
  await deleteChatMessage(c.env.bindings.DB, found.message.id);
  c.env.activities.sendNow({ kind: "chat_message", messageId: found.message.id, action: "delete" });
  await changed(c, found.server.id, "message_deleted", { channelId: found.message.channelId, messageId: found.message.id });
  return c.body(null, 204);
});

const emojiOf = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 64) : "");

chatApi.post("/messages/:id/reactions", async (c) => {
  const found = await ownMessage(c);
  if (!found) return error(c, 404, "There's no such message");
  const emoji = emojiOf((await body<{ emoji: string }>(c)).emoji);
  if (!emoji || /\s/.test(emoji)) return error(c, 422, "emoji is the reaction");
  const me = c.get("account");
  const apId = `${urls.user(me.domain, me.username)}#chat-reactions/${crypto.randomUUID()}`;
  if (await addChatReaction(c.env.bindings.DB, found.message.id, me.id, emoji, apId)) {
    c.env.activities.sendNow({ kind: "chat_reaction", messageId: found.message.id, accountId: me.id, emoji, apId, undo: false });
    await changed(c, found.server.id, "reaction", { channelId: found.message.channelId, messageId: found.message.id });
  }
  return c.json((await messageViews(c, [found.message]))[0]);
});

chatApi.delete("/messages/:id/reactions", async (c) => {
  const found = await ownMessage(c);
  if (!found) return error(c, 404, "There's no such message");
  const emoji = emojiOf(c.req.query("emoji"));
  const me = c.get("account");
  const removed = await removeChatReaction(c.env.bindings.DB, found.message.id, me.id, emoji);
  if (removed?.apId) {
    c.env.activities.sendNow({ kind: "chat_reaction", messageId: found.message.id, accountId: me.id, emoji, apId: removed.apId, undo: true });
    await changed(c, found.server.id, "reaction", { channelId: found.message.channelId, messageId: found.message.id });
  }
  return c.json((await messageViews(c, [found.message]))[0]);
});

// --- pins and typing ------------------------------------------------------------

chatApi.get("/channels/:id/pins", async (c) => {
  const db = c.env.bindings.DB;
  const channel = await chatChannelById(db, num(c.req.param("id")) ?? -1);
  if (!channel || channel.removed || !(await seen(c, channel.serverId))) return error(c, 404, "There's no such channel");
  return c.json({ messages: await messageViews(c, await chatPins(db, channel.id)) });
});

for (const [method, pinned] of [["post", true], ["delete", false]] as const) {
  chatApi[method]("/messages/:id/pin", async (c) => {
    const found = await ownMessage(c);
    if (!found) return error(c, 404, "There's no such message");
    if (!manages(found.server, found.member)) return error(c, 403, "Only the group's admins can pin messages");
    await setChatPinned(c.env.bindings.DB, found.message.id, pinned);
    c.env.activities.sendNow({ kind: "chat_pinned", messageId: found.message.id, pinned });
    await changed(c, found.server.id, "pins", { channelId: found.message.channelId, messageId: found.message.id });
    return c.json((await messageViews(c, [(await chatMessageById(c.env.bindings.DB, found.message.id))!]))[0]);
  });
}

/** Someone typing in a channel: the others here watching it hear of it (it isn't federated, as in Harmony). */
chatApi.post("/channels/:id/typing", async (c) => {
  const found = await writable(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "You can't write in that channel");
  const me = c.get("account");
  await emitChatEvent(c.env.bindings.DB, { serverId: found.server.id, type: "typing", channelId: found.channel.id, by: me.id });
  return c.body(null, 204);
});

// --- webhooks -------------------------------------------------------------------

const webhookUrl = (c: C, w: { channelId: number; token: string }) => `https://${c.env.domain.domain}/webhooks/channels/${w.channelId}/${w.token}`;

chatApi.get("/servers/:id/webhooks", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can see its webhooks");
  const hooks = await chatWebhooksOf(c.env.bindings.DB, found.server.id);
  return c.json(hooks.map((w) => ({ id: String(w.id), channel_id: String(w.channelId), name: w.name, url: webhookUrl(c, w) })));
});

chatApi.post("/channels/:id/webhooks", async (c) => {
  const found = await managedChannel(c);
  if (!found || found.channel.kind !== "text") return error(c, 404, "There's no such channel you can change");
  const input = await body<{ name: string }>(c);
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 80) : "Webhook";
  const hook = await createChatWebhook(c.env.bindings.DB, { serverId: found.server.id, channelId: found.channel.id, name, createdBy: c.get("account").id });
  return c.json({ id: String(hook.id), channel_id: String(hook.channelId), name: hook.name, url: webhookUrl(c, hook) });
});

chatApi.delete("/webhooks/:id", async (c) => {
  const db = c.env.bindings.DB;
  const hook = await chatWebhook(db, num(c.req.param("id")) ?? -1);
  const found = hook ? await seen(c, hook.serverId) : null;
  if (!hook || !found || !manages(found.server, found.member)) return error(c, 404, "There's no such webhook");
  await deleteChatWebhook(db, hook.id);
  return c.body(null, 204);
});

const WEBHOOK_PATH = /^\/webhooks\/channels\/(\d+)\/([A-Za-z0-9_-]{16,64})$/;
export const isChatWebhookPath = (path: string) => WEBHOOK_PATH.test(path);

/**
 * POST /webhooks/channels/{channel}/{token}: a message from elsewhere (CI, a
 * feed reader, a Discord bot), in Discord's execute-webhook body: content,
 * username, avatar_url and embeds. Answers 204, or the message with ?wait=true.
 */
export async function handleChatWebhook(request: Request, ctx: RequestContext): Promise<Response> {
  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (request.method !== "POST") return reply(405, { message: "Method not allowed" });
  const url = new URL(request.url);
  const [, channelId, token] = WEBHOOK_PATH.exec(url.pathname)!;
  const db = ctx.bindings.DB;
  const channel = await chatChannelById(db, Number(channelId));
  const hooks = channel ? await chatWebhooksOf(db, channel.serverId) : [];
  const hook = hooks.find((w) => w.channelId === channel?.id && w.token.length === token!.length && w.token === token);
  if (!channel || channel.removed || !hook) return reply(404, { message: "Unknown Webhook" });
  const server = await chatServerById(db, channel.serverId);
  const creator = await accountById(db, hook.createdBy);
  if (!server?.local || !creator) return reply(404, { message: "Unknown Webhook" });
  const payload = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!payload) return reply(400, { message: "Cannot send an empty message" });
  const lines: string[] = [];
  if (typeof payload.content === "string" && payload.content.trim()) lines.push(payload.content.slice(0, 2000));
  for (const e of (Array.isArray(payload.embeds) ? payload.embeds : []).slice(0, 10) as Record<string, unknown>[]) {
    const title = typeof e.title === "string" ? e.title.slice(0, 256) : "";
    const link = typeof e.url === "string" && /^https?:\/\//.test(e.url) ? e.url : "";
    const description = typeof e.description === "string" ? e.description.slice(0, 2000) : "";
    if (title) lines.push(link ? `**[${title}](${link})**` : `**${title}**`);
    else if (link) lines.push(link);
    if (description) lines.push(description.split("\n").map((l) => `> ${l}`).join("\n"));
  }
  const content = lines.join("\n\n").trim();
  if (!content) return reply(400, { message: "Cannot send an empty message" });
  const name = typeof payload.username === "string" && payload.username.trim() ? payload.username.trim().slice(0, 80) : hook.name;
  const avatar = typeof payload.avatar_url === "string" && /^https:\/\//.test(payload.avatar_url) ? payload.avatar_url : hook.avatarUrl;
  const message = await createChatMessage(db, {
    apId: urls.chatMessage(creator.domain, crypto.randomUUID()),
    serverId: server.id,
    channelId: channel.id,
    accountId: creator.id,
    source: content,
    contentHtml: markdownToHtml(content),
    authorName: name,
    authorAvatar: avatar,
    webhookId: hook.id,
  });
  ctx.activities.sendNow({ kind: "chat_message", messageId: message!.id, action: "create" });
  await emitChatEvent(db, { serverId: server.id, type: "message", channelId: channel.id, messageId: message!.id });
  if (url.searchParams.get("wait") === "true") return reply(200, { id: String(message!.id), channel_id: String(channel.id), content });
  return reply(204);
}
