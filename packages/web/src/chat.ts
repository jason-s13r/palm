import { escapeHtml, markdownToHtml, mentionsIn, urls, type RequestContext } from "@palm/core";
import {
  accountById,
  accountByApId,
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
  addChatEmoji,
  chatChannelMemberIds,
  chatEmojis,
  chatPollChoices,
  chatThreadById,
  chatThreadByParent,
  chatThreadsFor,
  createChatThread,
  removeChatEmoji,
  setChatChannelMember,
  setChatChannelPrivate,
  visibleChannelIds,
  voteChatPoll,
  voteRemoteChatPoll,
  chatChannelAccessIds,
  chatRoles,
  chatRoleById,
  createChatRole,
  updateChatRole,
  deleteChatRole,
  chatMemberRoleIds,
  setChatMemberRoles,
  chatChannelRoleIds,
  setChatChannelRole,
  setChatChannelEncrypted,
  postChatNotice,
  chatStickers,
  chatStickerById,
  addChatSticker,
  removeChatSticker,
  type ChatSystem,
  registerChatDevice,
  chatDevicesOf,
  chatDevicesByIds,
  chatDeviceByUuid,
  revokeChatDevice,
  putChatKeyShares,
  chatKeySharesFor,
  requestChatKeys,
  chatKeyRequestsFor,
  type ChatDevice,
  type ChatGroupRole,
  type ChatPoll,
  type ChatThread,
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
  private: ch.private,
  encrypted: ch.encrypted,
  voice_encrypted: ch.voiceEncrypted,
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
  const threads = await chatThreadsFor(db, messages.filter((m) => m.threadId === null).map((m) => m.id));
  const choices = await chatPollChoices(db, messages.filter((m) => m.poll).map((m) => m.id), me.id);
  // The people notices name, by actor ID (palm's own people by their handle).
  const named = new Map<string, Account>();
  for (const id of new Set(messages.flatMap((m) => (m.system ? [m.system.subject, m.system.actor] : [])).filter((v): v is string => !!v))) {
    const account = await accountForActorId(c, id);
    if (account) named.set(id, account);
  }
  return messages.map((m) => {
    const author = authors.get(m.accountId);
    const reply = m.replyTo ? replies.get(m.replyTo) : undefined;
    const replyAuthor = reply ? authors.get(reply.accountId) : undefined;
    // A message its group sent itself (a bot's or webhook's elsewhere) has no account here.
    const shown = author
      ? accountView(ctx, author)
      : m.authorName
        ? { id: "0", username: m.authorName, acct: m.authorName, display_name: m.authorName, avatar: m.authorAvatar ?? urls.avatar(ctx.host, m.apId), url: null }
        : null;
    return {
      id: String(m.id),
      channel_id: String(m.channelId),
      server_id: String(m.serverId),
      uri: m.apId,
      // A webhook's message shows under the name and picture its sender gave.
      account: shown && m.authorName ? { ...shown, display_name: m.authorName, avatar: m.authorAvatar ?? shown.avatar } : shown,
      webhook: m.webhookId !== null || m.authorName !== null,
      content: m.deleted || m.encrypted ? "" : m.contentHtml,
      text: m.deleted || m.encrypted ? "" : m.source,
      // End-to-end encrypted: the envelope browsers here decrypt; null when it came from another instance (unreadable).
      encrypted: m.encrypted,
      envelope: m.encrypted && !m.deleted ? envelopeOf(m.source) : null,
      attachments: m.deleted
        ? []
        : m.attachments.map((a) => ({
            url: a.url,
            type: a.mediaType,
            description: a.name,
            width: a.width ?? null,
            height: a.height ?? null,
            sticker: a.sticker ? { name: a.sticker.name, description: a.sticker.description } : null,
          })),
      reply_to: reply
        ? {
            id: String(reply.id),
            account: replyAuthor ? { acct: accountView(ctx, replyAuthor).acct, display_name: replyAuthor.displayName || replyAuthor.username } : null,
            text: reply.deleted || reply.encrypted ? "" : reply.source.slice(0, 140),
            encrypted: reply.encrypted,
            deleted: reply.deleted,
          }
        : null,
      reactions: reactions.get(m.id) ?? [],
      mentions_me: mentioned.get(m.id)?.includes(me.id) ?? false,
      system: m.system
        ? {
            type: m.system.type,
            subject: m.system.subject && named.get(m.system.subject) ? accountView(ctx, named.get(m.system.subject)!) : null,
            actor: m.system.actor && named.get(m.system.actor) ? accountView(ctx, named.get(m.system.actor)!) : null,
            actor_name: m.system.actorName ?? null,
            reason: m.system.reason ?? null,
            thread_name: m.system.threadName ?? null,
          }
        : null,
      thread_id: m.threadId ? String(m.threadId) : null,
      thread: threads.get(m.id) ? threadView(threads.get(m.id)!.thread, threads.get(m.id)!.count, threads.get(m.id)!.lastAt) : null,
      poll: m.poll && !m.deleted ? pollView(m.poll, choices.get(m.id) ?? []) : null,
      pinned_at: iso(m.pinnedAt),
      created_at: iso(m.createdAt),
      edited_at: iso(m.editedAt),
      deleted: m.deleted,
      mine: m.accountId === me.id,
    };
  });
}

/** An encrypted message's envelope, as its sender's browser made it. */
interface Envelope {
  v: 1;
  /** The sender's session (its key is shared per device). */
  s: string;
  /** The message's index in the session. */
  n: number;
  /** The sending device. */
  d: number;
  iv: string;
  ct: string;
  sig: string;
}

const B64 = /^[A-Za-z0-9+/_-]+={0,2}$/;

/** An envelope as sent, checked for shape and size; palm can't read inside it. */
function envelopeFrom(v: unknown): Envelope | null {
  if (typeof v !== "object" || v === null) return null;
  const e = v as Record<string, unknown>;
  const ok =
    typeof e.s === "string" && /^[0-9A-Za-z-]{8,64}$/.test(e.s) &&
    Number.isInteger(e.n) && (e.n as number) >= 0 && (e.n as number) < 1_000_000 &&
    Number.isInteger(e.d) && (e.d as number) > 0 &&
    typeof e.iv === "string" && B64.test(e.iv) && e.iv.length <= 32 &&
    typeof e.ct === "string" && B64.test(e.ct) && e.ct.length <= 24_000 &&
    typeof e.sig === "string" && B64.test(e.sig) && e.sig.length <= 200;
  return ok ? { v: 1, s: e.s as string, n: e.n as number, d: e.d as number, iv: e.iv as string, ct: e.ct as string, sig: e.sig as string } : null;
}

function envelopeOf(source: string): Envelope | null {
  try {
    return envelopeFrom(JSON.parse(source));
  } catch {
    return null;
  }
}

const threadView = (t: ChatThread, count: number, lastAt: number | null) => ({
  id: String(t.id),
  name: t.name,
  channel_id: String(t.channelId),
  parent_id: t.parentId ? String(t.parentId) : null,
  count,
  last_at: iso(lastAt),
});

const pollView = (p: ChatPoll, mine: number[]) => ({
  options: p.options.map((o) => ({ title: o.title, votes: o.votes })),
  multiple: p.multiple,
  ends_at: iso(p.endsAt),
  expired: p.endsAt !== null && p.endsAt * 1000 < Date.now(),
  voters: p.voters,
  voted: mine,
});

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
  if (!(await canSeeChannel(c, channel, found.server, found.member))) return null;
  return { channel, ...found };
}

/**
 * Whether someone may see a channel: anyone in the group, or for a private
 * one, its admins and the people added to it. A group elsewhere only sends
 * its private channels to instances whose members may all see them.
 */
async function canSeeChannel(c: C, channel: ChatChannel, server: ChatServer, member: ChatMember | null): Promise<boolean> {
  if (!channel.private || !server.local) return true;
  if (member && (member.role === "owner" || member.role === "admin")) return true;
  return (await chatChannelAccessIds(c.env.bindings.DB, channel.id)).includes(c.get("account").id);
}

/** A channel's messages (or a thread's), to read, if the signed-in person may. */
async function readable(c: C, channelId: number | null) {
  if (channelId === null) return null;
  const channel = await chatChannelById(c.env.bindings.DB, channelId);
  if (!channel || channel.removed) return null;
  const found = await seen(c, channel.serverId);
  if (!found || !(await canSeeChannel(c, channel, found.server, found.member))) return null;
  return { channel, ...found };
}

const changed = (c: C, serverId: number, type: string, extra: { channelId?: number; messageId?: number } = {}) =>
  emitChatEvent(c.env.bindings.DB, { serverId, type, ...extra });

/** An account by its actor ID: palm's own people by the handle in it. */
async function accountForActorId(c: C, id: string): Promise<Account | null> {
  const db = c.env.bindings.DB;
  const remote = await accountByApId(db, id);
  if (remote) return remote;
  try {
    const url = new URL(id);
    const name = /^\/users\/([^/]+)$/.exec(url.pathname)?.[1];
    const local = name ? await accountByHandle(db, decodeURIComponent(name), url.host) : null;
    return local && !local.apId ? local : null;
  } catch {
    return null;
  }
}

const actorId = (a: Account) => a.apId ?? urls.user(a.domain, a.username);
const nameOf = (a: Account | null | undefined) => (a ? a.displayName || a.username : null);

/**
 * A notice in a group hosted here (someone joined, left, was removed, started a
 * thread, changed encryption), as Harmony posts them. Membership notices go to
 * the other instances too.
 */
async function notice(c: C, server: ChatServer, system: ChatSystem, people: { subject?: Account | null; actor?: Account | null }, channelId?: number) {
  if (!server.local) return;
  const message = await postChatNotice(
    c.env.bindings.DB,
    server,
    { ...system, subject: people.subject ? actorId(people.subject) : null, actor: people.actor ? actorId(people.actor) : null },
    { subject: nameOf(people.subject), actor: nameOf(people.actor) },
    channelId,
  );
  if (!message) return;
  if (system.type.startsWith("member_")) c.env.activities.sendNow({ kind: "chat_message", messageId: message.id, action: "create" });
  await changed(c, server.id, "message", { channelId: message.channelId, messageId: message.id });
}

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
  for (const { server, member } of mine) {
    const all = await chatChannelsOf(db, server.id);
    const visible = server.local ? await visibleChannelIds(db, me.id, all, member.role !== "member") : new Set(all.map((ch) => ch.id));
    channelsBy.set(server.id, all.filter((ch) => visible.has(ch.id)));
  }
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
  const all = await chatChannelsOf(db, server.id);
  const visible = server.local ? await visibleChannelIds(db, c.get("account").id, all, !!member && member.role !== "member") : new Set(all.map((ch) => ch.id));
  const channels = all.filter((ch) => visible.has(ch.id));
  const members = await chatMembers(db, server.id, 200);
  const owners = await accountsByIds(db, members.map((m) => m.accountId));
  const roles = await chatRoles(db, server.id);
  const held = await chatMemberRoleIds(db, server.id);
  const channelRoles = new Map(await Promise.all(channels.filter((ch) => ch.private).map(async (ch) => [ch.id, await chatChannelRoleIds(db, ch.id)] as const)));
  return {
    ...serverView(server, member),
    channels: channels.map((ch) => ({ ...channelView(ch), role_ids: (channelRoles.get(ch.id) ?? []).map(String) })),
    roles: roles.map(roleView),
    emojis: (await chatEmojis(db, server.id)).map((e) => ({ shortcode: e.shortcode, url: e.url })),
    members: members.map((m) => ({
      account: owners.get(m.accountId) ? accountView(c.env, owners.get(m.accountId)!) : null,
      role: m.role,
      role_ids: (held.get(m.accountId) ?? []).map(String),
      joined_at: iso(m.joinedAt),
    })),
    invites: manages(server, member)
      ? (await chatInvitesOf(db, server.id)).filter(inviteUsable).map((i) => ({
          code: i.code,
          url: `https://${server.domain}/invite/${i.code}`,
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
  await notice(c, found.server, { type: "member_leave" }, { subject: me });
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
  let refused = "";
  const found = await c.env.activities.resolveChatServer(query, me.id).catch((e: unknown) => {
    // The group's own server said no, with its reason.
    const m = /^chat_join_refused: (.+)$/.exec(e instanceof Error ? e.message : "");
    if (m) refused = m[1]!;
    return null;
  });
  if (refused) return error(c, 403, refused);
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
    await notice(c, server, { type: "member_join" }, { subject: me });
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
  return c.json({ code: invite.code, url: `https://${found.server.domain}/invite/${invite.code}`, uses: 0, max_uses: invite.maxUses, expires_at: iso(invite.expiresAt) });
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
      await notice(c, found.server, { type: input.action === "ban" ? "member_ban" : "member_kick" }, { subject: target, actor: c.get("account") });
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
  const input = await body<{ name: string; kind: string; topic: string; private: boolean; encrypted: boolean }>(c);
  const kind = input.kind === "category" ? "category" : "text";
  const name = kind === "category" ? (typeof input.name === "string" ? input.name.trim().slice(0, 50) : "") : channelName(input.name);
  if (!name) return error(c, 422, "A channel needs a name");
  const db = c.env.bindings.DB;
  if ((await chatChannelsOf(db, found.server.id)).length >= 200) return error(c, 422, "A group can have up to 200 channels");
  const channel = await createChatChannel(db, found.server, {
    name,
    kind,
    topic: typeof input.topic === "string" ? input.topic.trim().slice(0, 300) || null : null,
    private: kind === "text" && input.private === true,
  });
  if (kind === "text" && input.encrypted === true) await setChatChannelEncrypted(db, channel.id, true);
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(channelView((await chatChannelById(db, channel.id))!));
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
  const input = await body<{ name: string; topic: string | null; position: number; private: boolean; encrypted: boolean }>(c);
  if (typeof input.private === "boolean" && found.channel.kind === "text") await setChatChannelPrivate(c.env.bindings.DB, found.channel.id, input.private);
  // End-to-end encryption, from now on: messages already sent stay as they are.
  if (typeof input.encrypted === "boolean" && found.channel.kind === "text" && input.encrypted !== found.channel.encrypted) {
    await setChatChannelEncrypted(c.env.bindings.DB, found.channel.id, input.encrypted);
    await notice(c, found.server, { type: input.encrypted ? "channel_encryption_enabled" : "channel_encryption_disabled" }, { actor: c.get("account") }, found.channel.id);
  }
  const name = input.name === undefined ? undefined : found.channel.kind === "category" ? String(input.name).trim().slice(0, 50) : channelName(input.name);
  if (name === "") return error(c, 422, "A channel needs a name");
  await updateChatChannel(c.env.bindings.DB, found.channel.id, {
    name,
    topic: input.topic === null ? null : typeof input.topic === "string" ? input.topic.trim().slice(0, 300) || null : undefined,
    position: typeof input.position === "number" ? Math.max(0, Math.floor(input.position)) : undefined,
  });
  await updateChatServer(c.env.bindings.DB, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id, channelId: found.channel.id });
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
  const channel = (await readable(c, num(c.req.param("id"))))?.channel;
  if (!channel) return error(c, 404, "There's no such channel");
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
  const found = await writable(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "You can't write in that channel");
  return send(c, found, null);
});

chatApi.post("/threads/:id/messages", async (c) => {
  const thread = await chatThreadById(c.env.bindings.DB, num(c.req.param("id")) ?? -1);
  const found = thread ? await writable(c, thread.channelId) : null;
  if (!thread || !found) return error(c, 404, "You can't write in that thread");
  if (thread.archived) return error(c, 422, "That thread is closed");
  return send(c, found, thread);
});

/** A poll, as asked for: 2 to 10 options, for up to 30 days. */
function pollFrom(input: unknown): ChatPoll | null | "invalid" {
  if (input === undefined || input === null) return null;
  const p = input as { options?: unknown; multiple?: unknown; expires_in?: unknown };
  const options = Array.isArray(p.options) ? p.options.filter((o): o is string => typeof o === "string" && !!o.trim()).map((o) => o.trim().slice(0, 100)) : [];
  if (options.length < 2 || options.length > 10) return "invalid";
  const seconds = typeof p.expires_in === "number" && p.expires_in > 0 ? Math.min(p.expires_in, 30 * 86400) : null;
  return {
    options: options.map((title) => ({ title, votes: 0 })),
    multiple: p.multiple === true,
    endsAt: seconds ? Math.floor(Date.now() / 1000) + seconds : null,
    voters: 0,
  };
}

async function send(c: C, found: NonNullable<Awaited<ReturnType<typeof writable>>>, thread: ChatThread | null) {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  const input = await body<{ content: string; reply_to: string; media_ids: string[]; poll: unknown; envelope: unknown; mentions: unknown; sticker_id: string }>(c);
  if (found.channel.encrypted) return sendEncrypted(c, found, thread, input);
  if (input.envelope !== undefined) return error(c, 422, "That channel isn't encrypted");
  const content = typeof input.content === "string" ? input.content.replace(/\s+$/, "").slice(0, MAX_MESSAGE) : "";
  const attachments = await attachmentsFrom(c, input.media_ids);
  if (attachments === null) return error(c, 422, "Those attachments can't be used");
  // A sticker of this group: one a message, as on Harmony.
  if (input.sticker_id !== undefined) {
    const sticker = await chatStickerById(db, num(String(input.sticker_id)) ?? -1);
    if (!sticker || sticker.serverId !== found.server.id) return error(c, 422, "There's no such sticker in this group");
    attachments.unshift({
      url: sticker.url,
      mediaType: sticker.mediaType,
      name: sticker.description,
      width: sticker.width,
      height: sticker.height,
      sticker: { id: sticker.uuid, name: sticker.name, description: sticker.description },
    });
  }
  const poll = pollFrom(input.poll);
  if (poll === "invalid") return error(c, 422, "A poll needs 2 to 10 options");
  if (poll && !content.trim()) return error(c, 422, "A poll needs a question");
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
    replyTo: reply && reply.channelId === found.channel.id && reply.threadId === (thread?.id ?? null) ? reply.id : null,
    attachments,
    threadId: thread?.id ?? null,
    poll,
  });
  if (rendered.mentioned.length) await setChatMentions(db, message!.id, rendered.mentioned.map((a) => a.id));
  if (!thread) await markChatRead(db, me.id, found.channel.id, message!.id);
  c.env.activities.sendNow({ kind: "chat_message", messageId: message!.id, action: "create" });
  await changed(c, found.server.id, thread ? "thread_message" : "message", { channelId: found.channel.id, messageId: message!.id });
  return c.json((await messageViews(c, [message!]))[0]);
}

/**
 * A message in an encrypted channel: its sender's envelope, which palm stores
 * and passes on unread. Only local channels are encrypted this way; people
 * mentioned are named beside it, so they still hear about it.
 */
async function sendEncrypted(
  c: C,
  found: NonNullable<Awaited<ReturnType<typeof writable>>>,
  thread: ChatThread | null,
  input: Partial<{ reply_to: string; envelope: unknown; mentions: unknown; media_ids: unknown; poll: unknown }>,
) {
  const db = c.env.bindings.DB;
  const me = c.get("account");
  if (!found.server.local) return error(c, 403, "That channel is end-to-end encrypted on its home instance, so you can't write in it from here");
  if (input.media_ids !== undefined || input.poll !== undefined) return error(c, 422, "Pictures and polls can't be sent in an encrypted channel yet");
  const envelope = envelopeFrom(input.envelope);
  if (!envelope) return error(c, 422, "That channel is end-to-end encrypted: send an envelope, not text");
  const device = (await chatDevicesByIds(db, [envelope.d])).get(envelope.d);
  if (!device || device.accountId !== me.id) return error(c, 422, "That envelope names a device that isn't yours");
  const reply = input.reply_to ? await chatMessageById(db, num(String(input.reply_to)) ?? -1) : null;
  const message = await createChatMessage(db, {
    apId: urls.chatMessage(me.domain, crypto.randomUUID()),
    serverId: found.server.id,
    channelId: found.channel.id,
    accountId: me.id,
    source: JSON.stringify(envelope),
    contentHtml: "",
    replyTo: reply && reply.channelId === found.channel.id && reply.threadId === (thread?.id ?? null) ? reply.id : null,
    threadId: thread?.id ?? null,
    encrypted: true,
  });
  const mentioned = await mentionedMembers(c, found.server.id, input.mentions);
  if (mentioned.length) await setChatMentions(db, message!.id, mentioned);
  if (!thread) await markChatRead(db, me.id, found.channel.id, message!.id);
  c.env.activities.sendNow({ kind: "chat_message", messageId: message!.id, action: "create" });
  await changed(c, found.server.id, thread ? "thread_message" : "message", { channelId: found.channel.id, messageId: message!.id });
  return c.json((await messageViews(c, [message!]))[0]);
}

/** The members among the account IDs a browser names as mentioned. */
async function mentionedMembers(c: C, serverId: number, ids: unknown): Promise<number[]> {
  if (!Array.isArray(ids)) return [];
  const wanted = [...new Set(ids.map((id) => num(String(id))).filter((id): id is number => id !== null))].slice(0, 20);
  const out: number[] = [];
  for (const id of wanted) if ((await chatMember(c.env.bindings.DB, serverId, id))?.state === "active") out.push(id);
  return out;
}

chatApi.post("/channels/:id/read", async (c) => {
  const db = c.env.bindings.DB;
  const channel = (await readable(c, num(c.req.param("id"))))?.channel;
  if (!channel) return error(c, 404, "There's no such channel");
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
  const channel = await chatChannelById(db, message.channelId);
  if (!channel || !(await canSeeChannel(c, channel, found.server, found.member))) return null;
  return { message, ...found };
}

chatApi.patch("/messages/:id", async (c) => {
  const found = await ownMessage(c);
  if (!found || found.message.accountId !== c.get("account").id) return error(c, 404, "You can't edit that message");
  if (found.message.encrypted) {
    const envelope = envelopeFrom((await body<{ envelope: unknown }>(c)).envelope);
    const device = envelope ? (await chatDevicesByIds(c.env.bindings.DB, [envelope.d])).get(envelope.d) : undefined;
    if (!envelope || device?.accountId !== c.get("account").id) return error(c, 422, "An encrypted message is edited with a new envelope");
    await editChatMessage(c.env.bindings.DB, found.message.id, JSON.stringify(envelope), "");
    c.env.activities.sendNow({ kind: "chat_message", messageId: found.message.id, action: "update" });
    await changed(c, found.server.id, "message_updated", { channelId: found.message.channelId, messageId: found.message.id });
    return c.json((await messageViews(c, [(await chatMessageById(c.env.bindings.DB, found.message.id))!]))[0]);
  }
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
  const channel = (await readable(c, num(c.req.param("id"))))?.channel;
  if (!channel) return error(c, 404, "There's no such channel");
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
  if (channel.encrypted) return reply(403, { message: "This channel is end-to-end encrypted; webhooks can't post in it" });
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

// --- threads ----------------------------------------------------------------------

chatApi.post("/messages/:id/thread", async (c) => {
  const db = c.env.bindings.DB;
  const found = await ownMessage(c);
  if (!found || found.message.threadId !== null) return error(c, 404, "There's no such message to start a thread from");
  const existing = await chatThreadByParent(db, found.message.id);
  if (existing) return c.json(threadView(existing, 0, null));
  const input = await body<{ name: string }>(c);
  const name = (typeof input.name === "string" && input.name.trim() ? input.name.trim() : found.message.source.split("\n")[0]!.trim() || "Thread").slice(0, 100);
  const me = c.get("account");
  const thread = await createChatThread(db, { serverId: found.server.id, channelId: found.message.channelId, parentId: found.message.id, name, createdBy: me.id, domain: me.domain });
  await notice(c, found.server, { type: "thread_created", thread: thread.apId, threadName: thread.name }, { actor: me }, thread.channelId);
  c.env.activities.sendNow({ kind: "chat_thread", threadId: thread.id });
  await changed(c, found.server.id, "thread", { channelId: thread.channelId, messageId: found.message.id });
  return c.json(threadView(thread, 0, null));
});

chatApi.get("/threads/:id", async (c) => {
  const db = c.env.bindings.DB;
  const thread = await chatThreadById(db, num(c.req.param("id")) ?? -1);
  if (!thread || !(await readable(c, thread.channelId))) return error(c, 404, "There's no such thread");
  const parent = thread.parentId ? await chatMessageById(db, thread.parentId) : null;
  return c.json({ ...threadView(thread, 0, null), parent: parent ? (await messageViews(c, [parent]))[0] : null });
});

chatApi.get("/threads/:id/messages", async (c) => {
  const db = c.env.bindings.DB;
  const thread = await chatThreadById(db, num(c.req.param("id")) ?? -1);
  if (!thread || !(await readable(c, thread.channelId))) return error(c, 404, "There's no such thread");
  const before = num(c.req.query("before")) ?? undefined;
  const after = num(c.req.query("after")) ?? undefined;
  const found = await chatMessagesIn(db, thread.channelId, { before, after, limit: num(c.req.query("limit")) ?? 50, threadId: thread.id });
  return c.json({ messages: await messageViews(c, after !== undefined ? found : found.reverse()) });
});

// --- polls ------------------------------------------------------------------------

chatApi.post("/messages/:id/votes", async (c) => {
  const db = c.env.bindings.DB;
  const found = await ownMessage(c);
  const poll = found?.message.poll;
  if (!found || !poll) return error(c, 404, "There's no such poll");
  if (poll.endsAt !== null && poll.endsAt * 1000 < Date.now()) return error(c, 422, "That poll has ended");
  const input = await body<{ choices: unknown[] }>(c);
  const choices = [...new Set((Array.isArray(input.choices) ? input.choices : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < poll.options.length);
  if (!choices.length || (!poll.multiple && choices.length > 1)) return error(c, 422, poll.multiple ? "Pick at least one option" : "Pick one option");
  const me = c.get("account");
  // Votes are final, as Harmony's are.
  if ((await chatPollChoices(db, [found.message.id], me.id)).get(found.message.id)?.length) return error(c, 422, "You've voted in this poll already");
  // Vote IDs as Mastodon's and Harmony's: the voter, the poll's message and the answer.
  const pollUuid = found.message.apId.split("/").at(-1);
  const apIds = choices.map((choice) => `${urls.user(me.domain, me.username)}#votes/${pollUuid}/${choice}`);
  const updated = found.server.local
    ? await voteChatPoll(db, found.message.id, me.id, choices, apIds)
    : await voteRemoteChatPoll(db, found.message.id, me.id, choices, apIds);
  c.env.activities.sendNow({ kind: "chat_poll_voted", messageId: found.message.id, accountId: me.id });
  await changed(c, found.server.id, "message_updated", { channelId: found.message.channelId, messageId: found.message.id });
  return c.json({ ...(await messageViews(c, [(await chatMessageById(db, found.message.id))!]))[0], poll: updated ? pollView(updated, choices) : null });
});

// --- custom emoji -----------------------------------------------------------------

chatApi.get("/servers/:id/emojis", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  return c.json((await chatEmojis(c.env.bindings.DB, found.server.id)).map((e) => ({ shortcode: e.shortcode, url: e.url })));
});

chatApi.post("/servers/:id/emojis", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can add emoji");
  const input = await body<{ shortcode: string; media_id: string }>(c);
  const shortcode = typeof input.shortcode === "string" ? input.shortcode.trim().replace(/^:|:$/g, "").toLowerCase() : "";
  if (!/^[a-z0-9_]{2,32}$/.test(shortcode)) return error(c, 422, "A shortcode is 2 to 32 letters, numbers or underscores");
  const media = typeof input.media_id === "string" ? await mediaById(db, input.media_id) : null;
  if (!media || media.accountId !== c.get("account").id || !media.contentType.startsWith("image/")) return error(c, 422, "Upload a picture for the emoji first");
  if (media.size > 256 * 1024) return error(c, 422, "Emoji pictures can be up to 256 KB");
  if ((await chatEmojis(db, found.server.id)).length >= 200) return error(c, 422, "A group can have up to 200 emoji");
  if (!(await addChatEmoji(db, found.server.id, shortcode, urls.media(c.env.domain.domain, media.file)))) return error(c, 409, "That shortcode is taken");
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json((await chatEmojis(db, found.server.id)).map((e) => ({ shortcode: e.shortcode, url: e.url })));
});

chatApi.delete("/servers/:id/emojis/:shortcode", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can remove emoji");
  await removeChatEmoji(db, found.server.id, c.req.param("shortcode"));
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.body(null, 204);
});

// --- private channels -------------------------------------------------------------

chatApi.get("/channels/:id/members", async (c) => {
  const found = await managedChannel(c);
  if (!found) return error(c, 404, "There's no such channel you can change");
  const ids = await chatChannelMemberIds(c.env.bindings.DB, found.channel.id);
  const people = await accountsByIds(c.env.bindings.DB, ids);
  return c.json([...people.values()].map((a) => accountView(c.env, a)));
});

for (const [method, on] of [["post", true], ["delete", false]] as const) {
  chatApi[method]("/channels/:id/members/:account", async (c) => {
    const db = c.env.bindings.DB;
    const found = await managedChannel(c);
    if (!found) return error(c, 404, "There's no such channel you can change");
    const target = await accountById(db, num(c.req.param("account")) ?? -1);
    if (!target || (on && !(await chatMember(db, found.server.id, target.id)))) return error(c, 404, "They're not in this group");
    await setChatChannelMember(db, found.channel.id, target.id, on);
    c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
    await changed(c, found.server.id, "server");
    return c.body(null, 204);
  });
}

// --- roles ---------------------------------------------------------------------------

const roleView = (r: ChatGroupRole) => ({
  id: String(r.id),
  name: r.name,
  color: r.color,
  position: r.position,
  hoist: r.hoist,
  mentionable: r.mentionable,
  emoji: r.emoji,
  url: r.apId,
});

const colorOf = (v: unknown) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null);

chatApi.post("/servers/:id/roles", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can add roles");
  const input = await body<{ name: string; color: string; hoist: boolean; mentionable: boolean }>(c);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : "";
  if (!name) return error(c, 422, "A role needs a name");
  if ((await chatRoles(db, found.server.id)).length >= 100) return error(c, 422, "A group can have up to 100 roles");
  const role = await createChatRole(db, found.server.apId, found.server.id, { name, color: colorOf(input.color), hoist: input.hoist === true, mentionable: input.mentionable === true });
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(roleView(role));
});

async function managedRole(c: C) {
  const role = await chatRoleById(c.env.bindings.DB, num(c.req.param("id")) ?? -1);
  const found = role ? await seen(c, role.serverId) : null;
  return role && found && manages(found.server, found.member) ? { role, ...found } : null;
}

chatApi.patch("/roles/:id", async (c) => {
  const db = c.env.bindings.DB;
  const found = await managedRole(c);
  if (!found) return error(c, 404, "There's no such role you can change");
  const input = await body<{ name: string; color: string | null; position: number; hoist: boolean; mentionable: boolean }>(c);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 100) : undefined;
  if (name === "") return error(c, 422, "A role needs a name");
  await updateChatRole(db, found.role.id, {
    name,
    color: input.color === null ? null : input.color !== undefined ? colorOf(input.color) : undefined,
    position: typeof input.position === "number" ? Math.floor(input.position) : undefined,
    hoist: typeof input.hoist === "boolean" ? input.hoist : undefined,
    mentionable: typeof input.mentionable === "boolean" ? input.mentionable : undefined,
  });
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.json(roleView((await chatRoleById(db, found.role.id))!));
});

chatApi.delete("/roles/:id", async (c) => {
  const db = c.env.bindings.DB;
  const found = await managedRole(c);
  if (!found) return error(c, 404, "There's no such role you can change");
  await deleteChatRole(db, found.role.id);
  await updateChatServer(db, found.server.id, {});
  c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id });
  await changed(c, found.server.id, "server");
  return c.body(null, 204);
});

/** A member's roles, all of them. */
chatApi.put("/servers/:id/members/:account/roles", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can give roles");
  const target = await accountById(db, num(c.req.param("account")) ?? -1);
  if (!target || !(await chatMember(db, found.server.id, target.id))) return error(c, 404, "They're not in this group");
  const input = await body<{ role_ids: unknown[] }>(c);
  const known = new Set((await chatRoles(db, found.server.id)).map((r) => r.id));
  const ids = (Array.isArray(input.role_ids) ? input.role_ids : []).map((id) => num(String(id))).filter((id): id is number => id !== null && known.has(id));
  await setChatMemberRoles(db, found.server.id, target.id, ids);
  c.env.activities.enqueue({ kind: "chat_member_roles", serverId: found.server.id, accountId: target.id });
  await changed(c, found.server.id, "membership");
  return c.json(await fullServer(c, found.server.id));
});

for (const [method, on] of [["post", true], ["delete", false]] as const) {
  chatApi[method]("/channels/:id/roles/:role", async (c) => {
    const db = c.env.bindings.DB;
    const found = await managedChannel(c);
    if (!found) return error(c, 404, "There's no such channel you can change");
    const role = await chatRoleById(db, num(c.req.param("role")) ?? -1);
    if (!role || role.serverId !== found.server.id) return error(c, 404, "There's no such role in this group");
    await setChatChannelRole(db, found.channel.id, role.id, on);
    c.env.activities.enqueue({ kind: "chat_server_updated", serverId: found.server.id, channelId: found.channel.id });
    await changed(c, found.server.id, "server");
    return c.body(null, 204);
  });
}

// --- end-to-end encryption: devices and keys ---------------------------------------
//
// Each browser has its own key pairs (ECDH to wrap keys, ECDSA to sign), kept in
// the browser; palm keeps their public halves. A sender's browser encrypts each
// message under its session key and wraps that key for every device that may
// read the channel. palm stores and hands out what it can't open.

const deviceView = (d: ChatDevice) => ({
  id: String(d.id),
  account_id: String(d.accountId),
  name: d.name,
  ecdh_key: d.ecdhKey,
  signing_key: d.signingKey,
  created_at: iso(d.createdAt),
  seen_at: iso(d.seenAt),
});

/** A public key as sent: a P-256 JWK with no private part. */
function publicJwk(v: unknown): string | null {
  if (typeof v !== "object" || v === null) return null;
  const k = v as Record<string, unknown>;
  if (k.kty !== "EC" || k.crv !== "P-256" || typeof k.x !== "string" || typeof k.y !== "string" || "d" in k) return null;
  if (!B64.test(k.x) || !B64.test(k.y) || k.x.length > 64 || k.y.length > 64) return null;
  return JSON.stringify({ kty: "EC", crv: "P-256", x: k.x, y: k.y });
}

/** The signed-in person's device, by the ID their browser gives. */
async function myDevice(c: C, id: unknown): Promise<ChatDevice | null> {
  const n = num(String(id ?? ""));
  const device = n !== null ? (await chatDevicesByIds(c.env.bindings.DB, [n])).get(n) : undefined;
  return device && device.accountId === c.get("account").id ? device : null;
}

/** An encrypted channel the signed-in person may read, with the people who may. */
async function encryptedChannel(c: C, id: number | null) {
  const found = await readable(c, id);
  if (!found || !found.channel.encrypted || !found.server.local || !active(found.member)) return null;
  return found;
}

/** Who may read a channel here: its group's active local members, or for a private one, those it's open to. */
async function readersOf(c: C, channel: ChatChannel): Promise<number[]> {
  const db = c.env.bindings.DB;
  const members = (await chatMembers(db, channel.serverId, 1000)).filter((m) => m.state === "active" && !m.apId);
  if (!channel.private) return members.map((m) => m.accountId);
  const open = new Set(await chatChannelAccessIds(db, channel.id));
  return members.filter((m) => m.role !== "member" || open.has(m.accountId)).map((m) => m.accountId);
}

chatApi.post("/devices", async (c) => {
  const input = await body<{ uuid: string; name: string; ecdh_key: unknown; signing_key: unknown }>(c);
  const ecdh = publicJwk(input.ecdh_key);
  const signing = publicJwk(input.signing_key);
  if (typeof input.uuid !== "string" || !/^[0-9a-f-]{36}$/.test(input.uuid) || !ecdh || !signing) return error(c, 422, "A device needs a UUID and two P-256 public keys");
  const mine = await chatDevicesOf(c.env.bindings.DB, [c.get("account").id]);
  if (mine.length >= 20 && !mine.some((d) => d.uuid === input.uuid)) return error(c, 422, "Up to 20 devices; remove one first");
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 80) || "Browser" : "Browser";
  const device = await registerChatDevice(c.env.bindings.DB, { accountId: c.get("account").id, uuid: input.uuid, name, ecdhKey: ecdh, signingKey: signing });
  if (!device) return error(c, 409, "That device is someone else's or was removed; make new keys");
  return c.json(deviceView(device));
});

chatApi.get("/devices", async (c) => {
  const ids = (c.req.query("ids") ?? "").split(",").map((v) => num(v)).filter((v): v is number => v !== null).slice(0, 100);
  // Others' public keys, to check who signed a message; or your own devices.
  if (ids.length) return c.json([...(await chatDevicesByIds(c.env.bindings.DB, ids)).values()].map(deviceView));
  return c.json((await chatDevicesOf(c.env.bindings.DB, [c.get("account").id])).map(deviceView));
});

chatApi.delete("/devices/:id", async (c) => {
  if (!(await revokeChatDevice(c.env.bindings.DB, c.get("account").id, num(c.req.param("id")) ?? -1))) return error(c, 404, "There's no such device of yours");
  return c.body(null, 204);
});

/** The devices that may read a channel: what a sender wraps its session key for. */
chatApi.get("/channels/:id/devices", async (c) => {
  const found = await encryptedChannel(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such encrypted channel");
  return c.json((await chatDevicesOf(c.env.bindings.DB, await readersOf(c, found.channel))).map(deviceView));
});

/** Wrapped session keys, from one of your devices to devices that may read the channel. */
chatApi.post("/channels/:id/keys", async (c) => {
  const db = c.env.bindings.DB;
  const found = await encryptedChannel(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such encrypted channel");
  const input = await body<{ device: string; shares: unknown[] }>(c);
  const from = await myDevice(c, input.device);
  if (!from) return error(c, 422, "device is one of your devices");
  const readers = new Set(await readersOf(c, found.channel));
  const raw = (Array.isArray(input.shares) ? input.shares : []).slice(0, 200) as Record<string, unknown>[];
  const targets = await chatDevicesByIds(db, raw.map((k) => num(String(k.device_id ?? ""))).filter((n): n is number => n !== null));
  const shares = raw.flatMap((k) => {
    const to = targets.get(num(String(k.device_id ?? "")) ?? -1);
    const ok = to && readers.has(to.accountId) && typeof k.session === "string" && /^[0-9A-Za-z-]{8,64}$/.test(k.session) && typeof k.wrapped === "string" && B64.test(k.wrapped) && k.wrapped.length <= 200;
    return ok ? [{ session: k.session as string, channelId: found.channel.id, deviceId: to.id, fromDevice: from.id, wrapped: k.wrapped as string }] : [];
  });
  await putChatKeyShares(db, shares);
  return c.json({ stored: shares.length });
});

/** The session keys wrapped for one of your devices, with the senders' public keys. */
chatApi.get("/channels/:id/keys", async (c) => {
  const db = c.env.bindings.DB;
  const found = await encryptedChannel(c, num(c.req.param("id")));
  const device = await myDevice(c, c.req.query("device"));
  if (!found || !device) return error(c, 404, "There's no such encrypted channel or device");
  const sessions = (c.req.query("sessions") ?? "").split(",").filter((v) => /^[0-9A-Za-z-]{8,64}$/.test(v));
  const shares = await chatKeySharesFor(db, device.id, sessions.length ? { sessions } : { channelId: found.channel.id });
  const senders = await chatDevicesByIds(db, shares.map((k) => k.fromDevice));
  return c.json(
    shares
      .filter((k) => k.channelId === found.channel.id)
      .map((k) => ({ session: k.session, wrapped: k.wrapped, from_device: senders.get(k.fromDevice) ? deviceView(senders.get(k.fromDevice)!) : null })),
  );
});

/** Asks the channel's other devices for session keys this device lacks. */
chatApi.post("/channels/:id/keys/requests", async (c) => {
  const found = await encryptedChannel(c, num(c.req.param("id")));
  const input = await body<{ device: string; sessions: unknown[] }>(c);
  const device = await myDevice(c, input.device);
  if (!found || !device) return error(c, 404, "There's no such encrypted channel or device");
  const sessions = (Array.isArray(input.sessions) ? input.sessions : []).filter((v): v is string => typeof v === "string" && /^[0-9A-Za-z-]{8,64}$/.test(v));
  await requestChatKeys(c.env.bindings.DB, device.id, found.channel.id, sessions);
  return c.body(null, 204);
});

/**
 * Requests this device could answer: sessions it holds, asked for by devices
 * that may read the channel. The browser wraps the key for each and posts it.
 */
chatApi.get("/keys/requests", async (c) => {
  const db = c.env.bindings.DB;
  const device = await myDevice(c, c.req.query("device"));
  if (!device) return error(c, 404, "There's no such device of yours");
  const me = c.get("account");
  const channels = (await chatServersOf(db, me.id)).filter((s) => s.server.local);
  const ids: number[] = [];
  for (const { server } of channels) for (const ch of await chatChannelsOf(db, server.id)) if (ch.encrypted) ids.push(ch.id);
  const asked = await chatKeyRequestsFor(db, device.id, ids);
  const devices = await chatDevicesByIds(db, asked.map((r) => r.deviceId));
  const out = [];
  for (const r of asked) {
    const to = devices.get(r.deviceId);
    const channel = to ? await chatChannelById(db, r.channelId) : null;
    if (!to || !channel || !(await readersOf(c, channel)).includes(to.accountId)) continue;
    out.push({ session: r.session, channel_id: String(r.channelId), device: deviceView(to) });
  }
  return c.json(out);
});

// --- stickers ------------------------------------------------------------------------

const stickerView = (s: { id: number; name: string; description: string; url: string; width: number | null; height: number | null }) => ({
  id: String(s.id),
  name: s.name,
  description: s.description,
  url: s.url,
  width: s.width,
  height: s.height,
});

chatApi.get("/servers/:id/stickers", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found) return error(c, 404, "There's no such group here");
  return c.json((await chatStickers(c.env.bindings.DB, found.server.id)).map(stickerView));
});

chatApi.post("/servers/:id/stickers", async (c) => {
  const db = c.env.bindings.DB;
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can add stickers");
  const input = await body<{ name: string; description: string; media_id: string }>(c);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 30) : "";
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 300) : "";
  if (!name || !description) return error(c, 422, "A sticker needs a name and a description of what it shows");
  const media = typeof input.media_id === "string" ? await mediaById(db, input.media_id) : null;
  if (!media || media.accountId !== c.get("account").id || !media.contentType.startsWith("image/")) return error(c, 422, "Upload the sticker's picture first");
  if (media.size > 512 * 1024) return error(c, 422, "Sticker pictures can be up to 512 KB");
  if ((await chatStickers(db, found.server.id)).length >= 60) return error(c, 422, "A group can have up to 60 stickers");
  const sticker = await addChatSticker(db, {
    serverId: found.server.id,
    name,
    description,
    url: urls.media(c.env.domain.domain, media.file),
    mediaType: media.contentType,
    width: media.width,
    height: media.height,
  });
  await changed(c, found.server.id, "server");
  return c.json(stickerView(sticker));
});

chatApi.delete("/servers/:id/stickers/:sticker", async (c) => {
  const found = await seen(c, num(c.req.param("id")));
  if (!found || !manages(found.server, found.member)) return error(c, 403, "Only the group's admins can remove stickers");
  if (!(await removeChatSticker(c.env.bindings.DB, found.server.id, num(c.req.param("sticker")) ?? -1))) return error(c, 404, "There's no such sticker");
  await changed(c, found.server.id, "server");
  return c.body(null, 204);
});
