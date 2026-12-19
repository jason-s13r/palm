/**
 * Chat servers, as Harmony (mony.lol) federates them: Discord-style servers
 * with text channels, hosted by one instance and joined from others.
 *
 * - A server hosted here is `local`; palm checks its members and relays
 *   their messages to the other member instances.
 * - A server hosted elsewhere is kept as a copy for the people here who
 *   joined it: its channels, and the messages palm has been sent since.
 *
 * Every row carries its ActivityPub ID, minted for local ones, so incoming
 * activities are looked up one way whoever hosts the server.
 */

export type ChannelKind = "text" | "category" | "voice";
export type ChatRole = "owner" | "admin" | "member";
export type MemberState = "pending" | "active";

export interface ChatServer {
  id: number;
  uuid: string;
  apId: string;
  local: boolean;
  domain: string;
  slug: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  ownerId: number | null;
  public: boolean;
  inbox: string | null;
  membersUrl: string | null;
  memberCount: number;
  createdAt: number;
  updatedAt: number;
  fetchedAt: number | null;
}

export interface ChatChannel {
  id: number;
  serverId: number;
  uuid: string;
  apId: string;
  kind: ChannelKind;
  name: string;
  topic: string | null;
  categoryId: number | null;
  position: number;
  removed: boolean;
  createdAt: number;
  /** Seen by the group's admins and the people added to it. */
  private: boolean;
  /** End-to-end encrypted: messages are ciphertext only browsers can read. */
  encrypted: boolean;
  voiceEncrypted: boolean;
}

export interface ChatMember {
  serverId: number;
  accountId: number;
  role: ChatRole;
  state: MemberState;
  joinApId: string | null;
  joinedAt: number;
}

export interface ChatAttachment {
  url: string;
  mediaType: string;
  name: string | null;
  width?: number | null;
  height?: number | null;
  /** A sticker, as Harmony carries one: the image, with its name and description. */
  sticker?: { id: string; name: string; description: string } | null;
}

/** A notice with no author, as Harmony's harmony:system: actor IDs for the people it names. */
export interface ChatSystem {
  type: string;
  subject?: string | null;
  actor?: string | null;
  actorName?: string | null;
  reason?: string | null;
  thread?: string | null;
  threadName?: string | null;
}

export interface ChatMessage {
  id: number;
  apId: string;
  serverId: number;
  channelId: number;
  accountId: number;
  source: string;
  contentHtml: string;
  replyTo: number | null;
  attachments: ChatAttachment[];
  createdAt: number;
  editedAt: number | null;
  deleted: boolean;
  pinnedAt: number | null;
  /** A webhook's message: the name and picture its sender gave. */
  authorName: string | null;
  authorAvatar: string | null;
  webhookId: number | null;
  /** The thread it's in, if any; a thread's messages stay out of the channel. */
  threadId: number | null;
  poll: ChatPoll | null;
  /** Its source is an encrypted envelope (or, from another instance, unreadable). */
  encrypted: boolean;
  system: ChatSystem | null;
}

export interface ChatPoll {
  options: { title: string; votes: number }[];
  multiple: boolean;
  /** Unix seconds; null for no end. */
  endsAt: number | null;
  voters: number;
}

export interface ChatThread {
  id: number;
  serverId: number;
  channelId: number;
  uuid: string;
  apId: string;
  parentId: number | null;
  name: string;
  createdBy: number;
  createdAt: number;
  archived: boolean;
}

export interface ChatEmoji {
  id: number;
  serverId: number;
  shortcode: string;
  url: string;
  apId: string | null;
}

export interface ChatWebhook {
  id: number;
  serverId: number;
  channelId: number;
  token: string;
  name: string;
  avatarUrl: string | null;
  createdBy: number;
  createdAt: number;
}

export interface ChatInvite {
  code: string;
  serverId: number;
  createdBy: number;
  maxUses: number | null;
  uses: number;
  expiresAt: number | null;
  revoked: boolean;
  createdAt: number;
}

export interface ReactionCount {
  emoji: string;
  count: number;
  me: boolean;
}

const now = () => Math.floor(Date.now() / 1000);

/** A local server's ActivityPub ID; core's urls.chatServer mints the same. */
export const chatServerApId = (domain: string, uuid: string) => `https://${domain}/servers/${uuid}`;

// --- rows ---------------------------------------------------------------------

interface ServerRow {
  id: number;
  uuid: string;
  ap_id: string;
  local: number;
  domain: string;
  slug: string;
  name: string;
  description: string | null;
  icon_url: string | null;
  owner_id: number | null;
  public: number;
  inbox: string | null;
  members_url: string | null;
  member_count: number;
  created_at: number;
  updated_at: number;
  fetched_at: number | null;
}

const toServer = (r: ServerRow): ChatServer => ({
  id: r.id,
  uuid: r.uuid,
  apId: r.ap_id,
  local: r.local === 1,
  domain: r.domain,
  slug: r.slug,
  name: r.name,
  description: r.description,
  iconUrl: r.icon_url,
  ownerId: r.owner_id,
  public: r.public === 1,
  inbox: r.inbox,
  membersUrl: r.members_url,
  memberCount: r.member_count,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  fetchedAt: r.fetched_at,
});

interface ChannelRow {
  id: number;
  server_id: number;
  uuid: string;
  ap_id: string;
  kind: ChannelKind;
  name: string;
  topic: string | null;
  category_id: number | null;
  position: number;
  removed: number;
  created_at: number;
  private: number;
  encrypted: number;
  voice_encrypted: number;
}

const toChannel = (r: ChannelRow): ChatChannel => ({
  id: r.id,
  serverId: r.server_id,
  uuid: r.uuid,
  apId: r.ap_id,
  kind: r.kind,
  name: r.name,
  topic: r.topic,
  categoryId: r.category_id,
  position: r.position,
  removed: r.removed === 1,
  createdAt: r.created_at,
  private: r.private === 1,
  encrypted: r.encrypted === 1,
  voiceEncrypted: r.voice_encrypted === 1,
});

interface MemberRow {
  server_id: number;
  account_id: number;
  role: ChatRole;
  state: MemberState;
  join_ap_id: string | null;
  joined_at: number;
}

const toMember = (r: MemberRow): ChatMember => ({
  serverId: r.server_id,
  accountId: r.account_id,
  role: r.role,
  state: r.state,
  joinApId: r.join_ap_id,
  joinedAt: r.joined_at,
});

interface MessageRow {
  id: number;
  ap_id: string;
  server_id: number;
  channel_id: number;
  account_id: number;
  source: string;
  content_html: string;
  reply_to: number | null;
  attachments: string | null;
  created_at: number;
  edited_at: number | null;
  deleted: number;
  pinned_at: number | null;
  author_name: string | null;
  author_avatar: string | null;
  webhook_id: number | null;
  thread_id: number | null;
  poll: string | null;
  encrypted: number;
  system: string | null;
}

const toMessage = (r: MessageRow): ChatMessage => ({
  id: r.id,
  apId: r.ap_id,
  serverId: r.server_id,
  channelId: r.channel_id,
  accountId: r.account_id,
  source: r.source,
  contentHtml: r.content_html,
  replyTo: r.reply_to,
  attachments: r.attachments ? (JSON.parse(r.attachments) as ChatAttachment[]) : [],
  createdAt: r.created_at,
  editedAt: r.edited_at,
  deleted: r.deleted === 1,
  pinnedAt: r.pinned_at ?? null,
  authorName: r.author_name ?? null,
  authorAvatar: r.author_avatar ?? null,
  webhookId: r.webhook_id ?? null,
  threadId: r.thread_id ?? null,
  poll: r.poll ? (JSON.parse(r.poll) as ChatPoll) : null,
  encrypted: r.encrypted === 1,
  system: r.system ? (JSON.parse(r.system) as ChatSystem) : null,
});

interface InviteRow {
  code: string;
  server_id: number;
  created_by: number;
  max_uses: number | null;
  uses: number;
  expires_at: number | null;
  revoked: number;
  created_at: number;
}

const toInvite = (r: InviteRow): ChatInvite => ({
  code: r.code,
  serverId: r.server_id,
  createdBy: r.created_by,
  maxUses: r.max_uses,
  uses: r.uses,
  expiresAt: r.expires_at,
  revoked: r.revoked === 1,
  createdAt: r.created_at,
});

// --- servers ------------------------------------------------------------------

export async function chatServerById(db: D1Database, id: number): Promise<ChatServer | null> {
  const row = await db.prepare("SELECT * FROM chat_servers WHERE id = ?").bind(id).first<ServerRow>();
  return row ? toServer(row) : null;
}

export async function chatServerByApId(db: D1Database, apId: string): Promise<ChatServer | null> {
  const row = await db.prepare("SELECT * FROM chat_servers WHERE ap_id = ?").bind(apId).first<ServerRow>();
  return row ? toServer(row) : null;
}

/** A server by the UUID in its path, on one host (a copy's inbox shares the host's UUID). */
export async function chatServerByUuid(db: D1Database, uuid: string, host?: string): Promise<ChatServer | null> {
  const { results } = await db.prepare("SELECT * FROM chat_servers WHERE uuid = ?").bind(uuid).all<ServerRow>();
  const servers = results.map(toServer);
  if (!host) return servers.find((s) => s.local) ?? servers[0] ?? null;
  return servers.find((s) => new URL(s.apId).host.toLowerCase() === host.toLowerCase()) ?? servers[0] ?? null;
}

export async function localChatServerBySlug(db: D1Database, domain: string, slug: string): Promise<ChatServer | null> {
  const row = await db.prepare("SELECT * FROM chat_servers WHERE local = 1 AND domain = ? AND slug = ?").bind(domain, slug).first<ServerRow>();
  return row ? toServer(row) : null;
}

/** Whether a name is taken in the namespace people, communities and chat servers share. */
export async function chatSlugTaken(db: D1Database, domain: string, slug: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM accounts WHERE domain = ?1 AND username = ?2 AND ap_id IS NULL)
           OR EXISTS (SELECT 1 FROM communities WHERE domain = ?1 AND name = ?2 COLLATE NOCASE AND ap_id IS NULL)
           OR EXISTS (SELECT 1 FROM chat_servers WHERE domain = ?1 AND slug = ?2 AND local = 1) AS taken`,
    )
    .bind(domain, slug)
    .first<{ taken: number }>();
  return row?.taken === 1;
}

export interface NewLocalServer {
  domain: string;
  ownerId: number;
  name: string;
  slug: string;
  description?: string | null;
  public: boolean;
}

/** A server hosted here, owned by `ownerId`, with a #general channel. */
export async function createLocalChatServer(db: D1Database, input: NewLocalServer): Promise<ChatServer> {
  const uuid = crypto.randomUUID();
  const apId = chatServerApId(input.domain, uuid);
  const at = now();
  const row = await db
    .prepare(
      `INSERT INTO chat_servers (uuid, ap_id, local, domain, slug, name, description, owner_id, public, inbox, members_url, member_count, created_at, updated_at)
       VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8, ?2 || '/inbox', ?2 || '/members', 1, ?9, ?9) RETURNING *`,
    )
    .bind(uuid, apId, input.domain, input.slug, input.name, input.description ?? null, input.ownerId, input.public ? 1 : 0, at)
    .first<ServerRow>();
  const server = toServer(row!);
  await addChatMember(db, server.id, input.ownerId, "owner", "active", null);
  await createChatChannel(db, server, { name: "general" });
  return server;
}

export async function updateChatServer(
  db: D1Database,
  id: number,
  changes: { name?: string | undefined; description?: string | null | undefined; iconUrl?: string | null | undefined; public?: boolean | undefined },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (changes.name !== undefined) (sets.push("name = ?"), values.push(changes.name));
  if (changes.description !== undefined) (sets.push("description = ?"), values.push(changes.description));
  if (changes.iconUrl !== undefined) (sets.push("icon_url = ?"), values.push(changes.iconUrl));
  if (changes.public !== undefined) (sets.push("public = ?"), values.push(changes.public ? 1 : 0));
  if (!sets.length) return;
  sets.push("updated_at = ?");
  values.push(now(), id);
  await db.prepare(`UPDATE chat_servers SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
}

/** A server and everything in it. */
export async function deleteChatServer(db: D1Database, id: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE server_id = ?)").bind(id),
    db.prepare("DELETE FROM chat_reads WHERE channel_id IN (SELECT id FROM chat_channels WHERE server_id = ?)").bind(id),
    db.prepare("DELETE FROM chat_messages WHERE server_id = ?").bind(id),
    db.prepare("DELETE FROM chat_channels WHERE server_id = ?").bind(id),
    db.prepare("DELETE FROM chat_members WHERE server_id = ?").bind(id),
    db.prepare("DELETE FROM chat_bans WHERE server_id = ?").bind(id),
    db.prepare("DELETE FROM chat_invites WHERE server_id = ?").bind(id),
    db.prepare("DELETE FROM chat_servers WHERE id = ?").bind(id),
  ]);
}

export interface RemoteChannel {
  apId: string;
  uuid: string;
  kind: ChannelKind;
  name: string;
  topic: string | null;
  /** The category's ActivityPub ID. */
  category: string | null;
  position: number;
  private?: boolean;
  encrypted?: boolean;
  voiceEncrypted?: boolean;
}

export interface RemoteServer {
  apId: string;
  uuid: string;
  domain: string;
  slug: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  public: boolean;
  inbox: string;
  membersUrl: string | null;
  memberCount: number;
  channels: RemoteChannel[];
  /** The group's custom emoji, when its Group lists them. */
  emojis?: { shortcode: string; url: string; apId: string | null }[];
  /** The group's roles, for show; when its Group lists them. */
  roles?: RemoteRole[];
}

/** Keeps a copy of another instance's server, and its channels as its Group lists them. */
export async function upsertRemoteChatServer(db: D1Database, remote: RemoteServer): Promise<ChatServer> {
  const at = now();
  const row = await db
    .prepare(
      `INSERT INTO chat_servers (uuid, ap_id, local, domain, slug, name, description, icon_url, public, inbox, members_url, member_count, created_at, updated_at, fetched_at)
       VALUES (?1, ?2, 0, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?12)
       ON CONFLICT (ap_id) DO UPDATE SET slug = ?4, name = ?5, description = ?6, icon_url = ?7, public = ?8, inbox = ?9,
         members_url = ?10, member_count = ?11, updated_at = ?12, fetched_at = ?12
       WHERE local = 0
       RETURNING *`,
    )
    .bind(remote.uuid, remote.apId, remote.domain, remote.slug, remote.name, remote.description, remote.iconUrl, remote.public ? 1 : 0, remote.inbox, remote.membersUrl, remote.memberCount, at)
    .first<ServerRow>();
  const server = row ? toServer(row) : (await chatServerByApId(db, remote.apId))!;
  if (server.local) return server;
  const known = new Map((await chatChannelsOf(db, server.id, true)).map((c) => [c.apId, c]));
  // Categories first, so channels can name theirs.
  const ordered = [...remote.channels].sort((a, b) => Number(b.kind === "category") - Number(a.kind === "category"));
  const seen = new Set<string>();
  for (const c of ordered) {
    seen.add(c.apId);
    const categoryId = c.category ? (known.get(c.category)?.id ?? null) : null;
    const existing = known.get(c.apId);
    if (existing) {
      await db
        .prepare("UPDATE chat_channels SET kind = ?, name = ?, topic = ?, category_id = ?, position = ?, private = ?, encrypted = ?, voice_encrypted = ?, removed = 0 WHERE id = ?")
        .bind(c.kind, c.name, c.topic, categoryId, c.position, c.private ? 1 : 0, c.encrypted ? 1 : 0, c.voiceEncrypted ? 1 : 0, existing.id)
        .run();
      known.set(c.apId, { ...existing, kind: c.kind, name: c.name, topic: c.topic, categoryId, position: c.position, removed: false });
    } else {
      const created = await db
        .prepare(
          `INSERT INTO chat_channels (server_id, uuid, ap_id, kind, name, topic, category_id, position, private, encrypted, voice_encrypted, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ap_id) DO NOTHING RETURNING *`,
        )
        .bind(server.id, c.uuid, c.apId, c.kind, c.name, c.topic, categoryId, c.position, c.private ? 1 : 0, c.encrypted ? 1 : 0, c.voiceEncrypted ? 1 : 0, at)
        .first<ChannelRow>();
      if (created) known.set(c.apId, toChannel(created));
    }
  }
  for (const [apId, c] of known) if (!seen.has(apId) && !c.removed) await db.prepare("UPDATE chat_channels SET removed = 1 WHERE id = ?").bind(c.id).run();
  if (remote.emojis) await replaceChatEmojis(db, server.id, remote.emojis);
  if (remote.roles) await replaceChatRoles(db, server.id, remote.roles);
  return server;
}

/** The servers someone belongs to (or asked to join), with their role. */
export async function chatServersOf(db: D1Database, accountId: number): Promise<{ server: ChatServer; member: ChatMember }[]> {
  const { results } = await db
    .prepare(
      `SELECT s.*, m.role AS m_role, m.state AS m_state, m.join_ap_id AS m_join, m.joined_at AS m_joined
       FROM chat_members m JOIN chat_servers s ON s.id = m.server_id
       WHERE m.account_id = ? ORDER BY m.joined_at`,
    )
    .bind(accountId)
    .all<ServerRow & { m_role: ChatRole; m_state: MemberState; m_join: string | null; m_joined: number }>();
  return results.map((r) => ({
    server: toServer(r),
    member: { serverId: r.id, accountId, role: r.m_role, state: r.m_state, joinApId: r.m_join, joinedAt: r.m_joined },
  }));
}

/** Public servers hosted here, busiest first, for the directory. */
export async function publicChatServers(db: D1Database, domain: string, limit = 50): Promise<ChatServer[]> {
  const { results } = await db
    .prepare("SELECT * FROM chat_servers WHERE local = 1 AND domain = ? AND public = 1 ORDER BY member_count DESC, id LIMIT ?")
    .bind(domain, limit)
    .all<ServerRow>();
  return results.map(toServer);
}

// --- channels -----------------------------------------------------------------

export async function chatChannelsOf(db: D1Database, serverId: number, withRemoved = false): Promise<ChatChannel[]> {
  const { results } = await db
    .prepare(`SELECT * FROM chat_channels WHERE server_id = ? ${withRemoved ? "" : "AND removed = 0"} ORDER BY position, id`)
    .bind(serverId)
    .all<ChannelRow>();
  return results.map(toChannel);
}

export async function chatChannelById(db: D1Database, id: number): Promise<ChatChannel | null> {
  const row = await db.prepare("SELECT * FROM chat_channels WHERE id = ?").bind(id).first<ChannelRow>();
  return row ? toChannel(row) : null;
}

export async function chatChannelByApId(db: D1Database, apId: string): Promise<ChatChannel | null> {
  const row = await db.prepare("SELECT * FROM chat_channels WHERE ap_id = ?").bind(apId).first<ChannelRow>();
  return row ? toChannel(row) : null;
}

export async function createChatChannel(
  db: D1Database,
  server: Pick<ChatServer, "id" | "apId">,
  input: { name: string; kind?: ChannelKind; topic?: string | null; categoryId?: number | null; private?: boolean },
): Promise<ChatChannel> {
  const uuid = crypto.randomUUID();
  const position = await db.prepare("SELECT COALESCE(MAX(position) + 1, 0) AS p FROM chat_channels WHERE server_id = ?").bind(server.id).first<{ p: number }>();
  const row = await db
    .prepare(
      `INSERT INTO chat_channels (server_id, uuid, ap_id, kind, name, topic, category_id, position, private, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(server.id, uuid, `${server.apId}/channels/${uuid}`, input.kind ?? "text", input.name, input.topic ?? null, input.categoryId ?? null, position?.p ?? 0, input.private ? 1 : 0, now())
    .first<ChannelRow>();
  return toChannel(row!);
}

export async function updateChatChannel(
  db: D1Database,
  id: number,
  changes: { name?: string | undefined; topic?: string | null | undefined; position?: number | undefined; categoryId?: number | null | undefined },
): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  if (changes.name !== undefined) (sets.push("name = ?"), values.push(changes.name));
  if (changes.topic !== undefined) (sets.push("topic = ?"), values.push(changes.topic));
  if (changes.position !== undefined) (sets.push("position = ?"), values.push(changes.position));
  if (changes.categoryId !== undefined) (sets.push("category_id = ?"), values.push(changes.categoryId));
  if (!sets.length) return;
  values.push(id);
  await db.prepare(`UPDATE chat_channels SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
}

/** A channel taken away. Its row stays, so its ID isn't minted again. */
export async function removeChatChannel(db: D1Database, id: number): Promise<void> {
  await db.batch([
    db.prepare("UPDATE chat_channels SET removed = 1 WHERE id = ?").bind(id),
    db.prepare("UPDATE chat_channels SET category_id = NULL WHERE category_id = ?").bind(id),
    db.prepare("DELETE FROM chat_reactions WHERE message_id IN (SELECT id FROM chat_messages WHERE channel_id = ?)").bind(id),
    db.prepare("DELETE FROM chat_messages WHERE channel_id = ?").bind(id),
    db.prepare("DELETE FROM chat_reads WHERE channel_id = ?").bind(id),
  ]);
}

// --- members ------------------------------------------------------------------

export async function chatMember(db: D1Database, serverId: number, accountId: number): Promise<ChatMember | null> {
  const row = await db.prepare("SELECT * FROM chat_members WHERE server_id = ? AND account_id = ?").bind(serverId, accountId).first<MemberRow>();
  return row ? toMember(row) : null;
}

export async function chatMemberByJoin(db: D1Database, joinApId: string): Promise<ChatMember | null> {
  const row = await db.prepare("SELECT * FROM chat_members WHERE join_ap_id = ?").bind(joinApId).first<MemberRow>();
  return row ? toMember(row) : null;
}

export async function addChatMember(
  db: D1Database,
  serverId: number,
  accountId: number,
  role: ChatRole,
  state: MemberState,
  joinApId: string | null,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO chat_members (server_id, account_id, role, state, join_ap_id, joined_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (server_id, account_id) DO UPDATE SET state = excluded.state, join_ap_id = COALESCE(excluded.join_ap_id, join_ap_id)`,
    )
    .bind(serverId, accountId, role, state, joinApId, now())
    .run();
  await refreshMemberCount(db, serverId);
}

export async function setChatMemberState(db: D1Database, serverId: number, accountId: number, state: MemberState): Promise<void> {
  await db.prepare("UPDATE chat_members SET state = ? WHERE server_id = ? AND account_id = ?").bind(state, serverId, accountId).run();
  await refreshMemberCount(db, serverId);
}

export async function setChatMemberRole(db: D1Database, serverId: number, accountId: number, role: ChatRole): Promise<void> {
  await db.prepare("UPDATE chat_members SET role = ? WHERE server_id = ? AND account_id = ?").bind(role, serverId, accountId).run();
}

export async function removeChatMember(db: D1Database, serverId: number, accountId: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM chat_members WHERE server_id = ? AND account_id = ?").bind(serverId, accountId),
    db.prepare("DELETE FROM chat_reads WHERE account_id = ? AND channel_id IN (SELECT id FROM chat_channels WHERE server_id = ?)").bind(accountId, serverId),
  ]);
  await refreshMemberCount(db, serverId);
}

/** A local server's count follows its members; a copy keeps what its host says. */
async function refreshMemberCount(db: D1Database, serverId: number): Promise<void> {
  await db
    .prepare("UPDATE chat_servers SET member_count = (SELECT COUNT(*) FROM chat_members WHERE server_id = ?1 AND state = 'active') WHERE id = ?1 AND local = 1")
    .bind(serverId)
    .run();
}

export interface MemberWithAccount extends ChatMember {
  username: string;
  domain: string;
  displayName: string | null;
  avatarUrl: string | null;
  apId: string | null;
  inbox: string | null;
  sharedInbox: string | null;
}

export async function chatMembers(db: D1Database, serverId: number, limit = 500, state: MemberState | null = "active"): Promise<MemberWithAccount[]> {
  const { results } = await db
    .prepare(
      `SELECT m.*, a.username, a.domain, a.display_name, a.avatar_url, a.ap_id, a.inbox, a.shared_inbox
       FROM chat_members m JOIN accounts a ON a.id = m.account_id
       WHERE m.server_id = ? ${state ? "AND m.state = ?" : ""}
       ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.joined_at LIMIT ${Math.max(1, Math.min(limit, 1000))}`,
    )
    .bind(...(state ? [serverId, state] : [serverId]))
    .all<MemberRow & { username: string; domain: string; display_name: string | null; avatar_url: string | null; ap_id: string | null; inbox: string | null; shared_inbox: string | null }>();
  return results.map((r) => ({
    ...toMember(r),
    username: r.username,
    domain: r.domain,
    displayName: r.display_name,
    avatarUrl: r.avatar_url,
    apId: r.ap_id,
    inbox: r.inbox,
    sharedInbox: r.shared_inbox,
  }));
}

/** The people here in a server, who hear about it as it happens. */
export async function localChatMemberIds(db: D1Database, serverId: number): Promise<number[]> {
  const { results } = await db
    .prepare("SELECT m.account_id AS id FROM chat_members m JOIN accounts a ON a.id = m.account_id WHERE m.server_id = ? AND a.ap_id IS NULL")
    .bind(serverId)
    .all<{ id: number }>();
  return results.map((r) => r.id);
}

/** The other instances with active members in a server hosted here: where its relays go. */
export async function chatMemberHosts(db: D1Database, serverId: number): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT a.ap_id AS ap_id FROM chat_members m JOIN accounts a ON a.id = m.account_id
       WHERE m.server_id = ? AND m.state = 'active' AND a.ap_id IS NOT NULL`,
    )
    .bind(serverId)
    .all<{ ap_id: string }>();
  return [...new Set(results.map((r) => new URL(r.ap_id).host.toLowerCase()))];
}

/** Whether an instance has an active member in a server (a signed fetch from it may read the server). */
export async function chatHostIsMember(db: D1Database, serverId: number, host: string): Promise<boolean> {
  const hosts = await chatMemberHosts(db, serverId);
  return hosts.includes(host.toLowerCase());
}

// --- bans ---------------------------------------------------------------------

export async function banFromChat(db: D1Database, serverId: number, accountId: number): Promise<void> {
  await db.prepare("INSERT OR IGNORE INTO chat_bans (server_id, account_id, created_at) VALUES (?, ?, ?)").bind(serverId, accountId, now()).run();
  await removeChatMember(db, serverId, accountId);
}

export async function unbanFromChat(db: D1Database, serverId: number, accountId: number): Promise<void> {
  await db.prepare("DELETE FROM chat_bans WHERE server_id = ? AND account_id = ?").bind(serverId, accountId).run();
}

export async function isBannedFromChat(db: D1Database, serverId: number, accountId: number): Promise<boolean> {
  return (await db.prepare("SELECT 1 AS x FROM chat_bans WHERE server_id = ? AND account_id = ?").bind(serverId, accountId).first()) !== null;
}

// --- invites ------------------------------------------------------------------

const CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXYZ23456789";

function inviteCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export async function createChatInvite(
  db: D1Database,
  serverId: number,
  createdBy: number,
  options: { maxUses?: number | null; expiresAt?: number | null } = {},
): Promise<ChatInvite> {
  const row = await db
    .prepare("INSERT INTO chat_invites (code, server_id, created_by, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *")
    .bind(inviteCode(), serverId, createdBy, options.maxUses ?? null, options.expiresAt ?? null, now())
    .first<InviteRow>();
  return toInvite(row!);
}

export async function chatInvite(db: D1Database, code: string): Promise<ChatInvite | null> {
  const row = await db.prepare("SELECT * FROM chat_invites WHERE code = ?").bind(code).first<InviteRow>();
  return row ? toInvite(row) : null;
}

export async function chatInvitesOf(db: D1Database, serverId: number): Promise<ChatInvite[]> {
  const { results } = await db.prepare("SELECT * FROM chat_invites WHERE server_id = ? AND revoked = 0 ORDER BY created_at DESC").bind(serverId).all<InviteRow>();
  return results.map(toInvite);
}

export const inviteUsable = (invite: ChatInvite) =>
  !invite.revoked && (invite.expiresAt === null || invite.expiresAt > now()) && (invite.maxUses === null || invite.uses < invite.maxUses);

/** Counts a use, if the invite still has one for this server. */
export async function useChatInvite(db: D1Database, code: string, serverId: number): Promise<boolean> {
  const result = await db
    .prepare(
      `UPDATE chat_invites SET uses = uses + 1 WHERE code = ? AND server_id = ? AND revoked = 0
       AND (expires_at IS NULL OR expires_at > ?) AND (max_uses IS NULL OR uses < max_uses)`,
    )
    .bind(code, serverId, now())
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function revokeChatInvite(db: D1Database, code: string): Promise<void> {
  await db.prepare("UPDATE chat_invites SET revoked = 1 WHERE code = ?").bind(code).run();
}

// --- messages -----------------------------------------------------------------

export interface NewChatMessage {
  apId: string;
  serverId: number;
  channelId: number;
  accountId: number;
  source: string;
  contentHtml: string;
  replyTo?: number | null;
  attachments?: ChatAttachment[];
  createdAt?: number;
  authorName?: string | null;
  authorAvatar?: string | null;
  webhookId?: number | null;
  threadId?: number | null;
  poll?: ChatPoll | null;
  encrypted?: boolean;
  system?: ChatSystem | null;
}

/** Stores a message; a second delivery of the same one returns null. */
export async function createChatMessage(db: D1Database, m: NewChatMessage): Promise<ChatMessage | null> {
  const row = await db
    .prepare(
      `INSERT INTO chat_messages (ap_id, server_id, channel_id, account_id, source, content_html, reply_to, attachments, created_at, author_name, author_avatar, webhook_id, thread_id, poll, encrypted, system)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ap_id) DO NOTHING RETURNING *`,
    )
    .bind(
      m.apId,
      m.serverId,
      m.channelId,
      m.accountId,
      m.source,
      m.contentHtml,
      m.replyTo ?? null,
      m.attachments?.length ? JSON.stringify(m.attachments) : null,
      m.createdAt ?? now(),
      m.authorName ?? null,
      m.authorAvatar ?? null,
      m.webhookId ?? null,
      m.threadId ?? null,
      m.poll ? JSON.stringify(m.poll) : null,
      m.encrypted ? 1 : 0,
      m.system ? JSON.stringify(m.system) : null,
    )
    .first<MessageRow>();
  return row ? toMessage(row) : null;
}

export async function chatMessageById(db: D1Database, id: number): Promise<ChatMessage | null> {
  const row = await db.prepare("SELECT * FROM chat_messages WHERE id = ?").bind(id).first<MessageRow>();
  return row ? toMessage(row) : null;
}

export async function chatMessageByApId(db: D1Database, apId: string): Promise<ChatMessage | null> {
  const row = await db.prepare("SELECT * FROM chat_messages WHERE ap_id = ?").bind(apId).first<MessageRow>();
  return row ? toMessage(row) : null;
}

export async function chatMessagesByIds(db: D1Database, ids: number[]): Promise<Map<number, ChatMessage>> {
  if (!ids.length) return new Map();
  const unique = [...new Set(ids)];
  const { results } = await db.prepare(`SELECT * FROM chat_messages WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(unique)).all<MessageRow>();
  return new Map(results.map((r) => [r.id, toMessage(r)]));
}

/** A channel's messages, newest first: before an ID (older), or after one (newer, oldest first). */
export async function chatMessagesIn(
  db: D1Database,
  channelId: number,
  options: { before?: number | undefined; after?: number | undefined; limit?: number | undefined; threadId?: number | undefined } = {},
): Promise<ChatMessage[]> {
  const limit = Math.max(1, Math.min(options.limit ?? 50, 100));
  // A channel's own messages, or one thread's.
  const where = options.threadId !== undefined ? "thread_id = ?1" : "channel_id = ?1 AND thread_id IS NULL";
  const scope = options.threadId ?? channelId;
  if (options.after !== undefined) {
    const { results } = await db
      .prepare(`SELECT * FROM chat_messages WHERE ${where} AND id > ?2 ORDER BY id LIMIT ?3`)
      .bind(scope, options.after, limit)
      .all<MessageRow>();
    return results.map(toMessage);
  }
  const { results } = await db
    .prepare(`SELECT * FROM chat_messages WHERE ${where} AND id < ?2 ORDER BY id DESC LIMIT ?3`)
    .bind(scope, options.before ?? Number.MAX_SAFE_INTEGER, limit)
    .all<MessageRow>();
  return results.map(toMessage);
}

export async function editChatMessage(db: D1Database, id: number, source: string, contentHtml: string, attachments?: ChatAttachment[]): Promise<void> {
  await db
    .prepare("UPDATE chat_messages SET source = ?, content_html = ?, attachments = COALESCE(?, attachments), edited_at = ? WHERE id = ? AND deleted = 0")
    .bind(source, contentHtml, attachments ? JSON.stringify(attachments) : null, now(), id)
    .run();
}

/** A deleted message keeps its row (replies still point at it) and nothing else. */
export async function deleteChatMessage(db: D1Database, id: number): Promise<void> {
  await db.batch([
    db.prepare("UPDATE chat_messages SET deleted = 1, source = '', content_html = '', attachments = NULL WHERE id = ?").bind(id),
    db.prepare("DELETE FROM chat_reactions WHERE message_id = ?").bind(id),
  ]);
}

/** The newest message in each of a person's channels, for the chat list. */
export async function lastChatMessages(db: D1Database, channelIds: number[]): Promise<Map<number, ChatMessage>> {
  if (!channelIds.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT m.* FROM chat_messages m
       JOIN (SELECT channel_id, MAX(id) AS id FROM chat_messages WHERE thread_id IS NULL AND channel_id IN (SELECT value FROM json_each(?)) GROUP BY channel_id) last
       ON last.id = m.id`,
    )
    .bind(JSON.stringify(channelIds))
    .all<MessageRow>();
  return new Map(results.map((r) => [r.channel_id, toMessage(r)]));
}

// --- reactions ----------------------------------------------------------------

/** Adds a reaction; false when it was already there. */
export async function addChatReaction(db: D1Database, messageId: number, accountId: number, emoji: string, apId: string | null): Promise<boolean> {
  const result = await db
    .prepare("INSERT OR IGNORE INTO chat_reactions (message_id, account_id, emoji, ap_id, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(messageId, accountId, emoji, apId, now())
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** Takes a reaction back, returning its ActivityPub ID (for the Undo) if it was there. */
export async function removeChatReaction(db: D1Database, messageId: number, accountId: number, emoji: string): Promise<{ apId: string | null } | null> {
  const row = await db
    .prepare("DELETE FROM chat_reactions WHERE message_id = ? AND account_id = ? AND emoji = ? RETURNING ap_id")
    .bind(messageId, accountId, emoji)
    .first<{ ap_id: string | null }>();
  return row ? { apId: row.ap_id } : null;
}

export async function chatReactionByApId(db: D1Database, apId: string): Promise<{ messageId: number; accountId: number; emoji: string } | null> {
  const row = await db
    .prepare("SELECT message_id, account_id, emoji FROM chat_reactions WHERE ap_id = ?")
    .bind(apId)
    .first<{ message_id: number; account_id: number; emoji: string }>();
  return row ? { messageId: row.message_id, accountId: row.account_id, emoji: row.emoji } : null;
}

export async function chatReactionsFor(db: D1Database, messageIds: number[], me: number | null): Promise<Map<number, ReactionCount[]>> {
  const out = new Map<number, ReactionCount[]>();
  if (!messageIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT message_id, emoji, COUNT(*) AS n, MAX(account_id = ?) AS mine, MIN(created_at) AS first
       FROM chat_reactions WHERE message_id IN (SELECT value FROM json_each(?))
       GROUP BY message_id, emoji ORDER BY first`,
    )
    .bind(me ?? -1, JSON.stringify(messageIds))
    .all<{ message_id: number; emoji: string; n: number; mine: number }>();
  for (const r of results) {
    const list = out.get(r.message_id) ?? [];
    list.push({ emoji: r.emoji, count: r.n, me: r.mine === 1 });
    out.set(r.message_id, list);
  }
  return out;
}

// --- reads --------------------------------------------------------------------

export async function markChatRead(db: D1Database, accountId: number, channelId: number, lastReadId: number): Promise<void> {
  await db
    .prepare(
      `INSERT INTO chat_reads (account_id, channel_id, last_read_id) VALUES (?, ?, ?)
       ON CONFLICT (account_id, channel_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
    )
    .bind(accountId, channelId, lastReadId)
    .run();
}

/** Unread messages from others in each channel (counted to 99), those mentioning the person, and where reading left off. */
export async function chatUnread(
  db: D1Database,
  accountId: number,
  channelIds: number[],
): Promise<Map<number, { unread: number; mentions: number; lastReadId: number }>> {
  const out = new Map<number, { unread: number; mentions: number; lastReadId: number }>();
  if (!channelIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT c.id AS channel_id, COALESCE(r.last_read_id, 0) AS last_read_id,
         (SELECT COUNT(*) FROM (SELECT 1 FROM chat_messages m WHERE m.channel_id = c.id AND m.thread_id IS NULL AND m.id > COALESCE(r.last_read_id, 0)
            AND m.account_id != ?1 AND m.deleted = 0 LIMIT 99)) AS unread,
         (SELECT COUNT(*) FROM (SELECT 1 FROM chat_mentions x JOIN chat_messages m ON m.id = x.message_id
            WHERE x.account_id = ?1 AND m.channel_id = c.id AND m.id > COALESCE(r.last_read_id, 0) AND m.deleted = 0 LIMIT 99)) AS mentions
       FROM chat_channels c LEFT JOIN chat_reads r ON r.channel_id = c.id AND r.account_id = ?1
       WHERE c.id IN (${channelIds.map((_, i) => `?${i + 2}`).join(", ")})`,
    )
    .bind(accountId, ...channelIds)
    .all<{ channel_id: number; last_read_id: number; unread: number; mentions: number }>();
  for (const r of results) out.set(r.channel_id, { unread: r.unread, mentions: r.mentions, lastReadId: r.last_read_id });
  return out;
}

// --- mentions and pins ------------------------------------------------------------

export async function setChatMentions(db: D1Database, messageId: number, accountIds: number[]): Promise<void> {
  const unique = [...new Set(accountIds)];
  const statements = [db.prepare("DELETE FROM chat_mentions WHERE message_id = ?").bind(messageId)];
  for (const id of unique) statements.push(db.prepare("INSERT OR IGNORE INTO chat_mentions (message_id, account_id) VALUES (?, ?)").bind(messageId, id));
  await db.batch(statements);
}

export async function chatMentionedIds(db: D1Database, messageIds: number[]): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (!messageIds.length) return out;
  const { results } = await db
    .prepare(`SELECT message_id, account_id FROM chat_mentions WHERE message_id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(messageIds))
    .all<{ message_id: number; account_id: number }>();
  for (const r of results) out.set(r.message_id, [...(out.get(r.message_id) ?? []), r.account_id]);
  return out;
}

export async function setChatPinned(db: D1Database, messageId: number, pinned: boolean): Promise<void> {
  await db.prepare("UPDATE chat_messages SET pinned_at = ? WHERE id = ?").bind(pinned ? now() : null, messageId).run();
}

/** A channel's pinned messages, newest pin first. */
export async function chatPins(db: D1Database, channelId: number): Promise<ChatMessage[]> {
  const { results } = await db
    .prepare("SELECT * FROM chat_messages WHERE channel_id = ? AND pinned_at IS NOT NULL AND deleted = 0 ORDER BY pinned_at DESC LIMIT 50")
    .bind(channelId)
    .all<MessageRow>();
  return results.map(toMessage);
}

// --- threads --------------------------------------------------------------------

interface ThreadRow {
  id: number;
  server_id: number;
  channel_id: number;
  uuid: string;
  ap_id: string;
  parent_id: number | null;
  name: string;
  created_by: number;
  created_at: number;
  archived: number;
}

const toThread = (r: ThreadRow): ChatThread => ({
  id: r.id,
  serverId: r.server_id,
  channelId: r.channel_id,
  uuid: r.uuid,
  apId: r.ap_id,
  parentId: r.parent_id,
  name: r.name,
  createdBy: r.created_by,
  createdAt: r.created_at,
  archived: r.archived === 1,
});

/** A thread under a message; one per message, so a second start returns the first. */
export async function createChatThread(
  db: D1Database,
  t: { serverId: number; channelId: number; parentId: number | null; name: string; createdBy: number; apId?: string; domain: string; createdAt?: number },
): Promise<ChatThread> {
  const uuid = t.apId?.split("/").at(-1) ?? crypto.randomUUID();
  const row = await db
    .prepare(
      `INSERT INTO chat_threads (server_id, channel_id, uuid, ap_id, parent_id, name, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING *`,
    )
    .bind(t.serverId, t.channelId, uuid, t.apId ?? `https://${t.domain}/threads/${uuid}`, t.parentId, t.name, t.createdBy, t.createdAt ?? now())
    .first<ThreadRow>();
  if (row) return toThread(row);
  const existing = t.apId ? await chatThreadByApId(db, t.apId) : t.parentId !== null ? await chatThreadByParent(db, t.parentId) : null;
  return existing!;
}

export async function chatThreadById(db: D1Database, id: number): Promise<ChatThread | null> {
  const row = await db.prepare("SELECT * FROM chat_threads WHERE id = ?").bind(id).first<ThreadRow>();
  return row ? toThread(row) : null;
}

export async function chatThreadByApId(db: D1Database, apId: string): Promise<ChatThread | null> {
  const row = await db.prepare("SELECT * FROM chat_threads WHERE ap_id = ?").bind(apId).first<ThreadRow>();
  return row ? toThread(row) : null;
}

export async function chatThreadByParent(db: D1Database, parentId: number): Promise<ChatThread | null> {
  const row = await db.prepare("SELECT * FROM chat_threads WHERE parent_id = ?").bind(parentId).first<ThreadRow>();
  return row ? toThread(row) : null;
}

/** The threads started from these messages, with how many messages each has and when the last came. */
export async function chatThreadsFor(db: D1Database, parentIds: number[]): Promise<Map<number, { thread: ChatThread; count: number; lastAt: number | null }>> {
  const out = new Map<number, { thread: ChatThread; count: number; lastAt: number | null }>();
  if (!parentIds.length) return out;
  const { results } = await db
    .prepare(
      `SELECT t.*, (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id = t.id AND m.deleted = 0) AS n,
              (SELECT MAX(created_at) FROM chat_messages m WHERE m.thread_id = t.id) AS last_at
       FROM chat_threads t WHERE t.parent_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(parentIds))
    .all<ThreadRow & { n: number; last_at: number | null }>();
  for (const r of results) if (r.parent_id !== null) out.set(r.parent_id, { thread: toThread(r), count: r.n, lastAt: r.last_at });
  return out;
}

// --- polls ----------------------------------------------------------------------

/**
 * A vote in a poll here: the person's choices replace any they made before,
 * and the counts are worked out again. Returns the poll as it now stands.
 */
export async function voteChatPoll(db: D1Database, messageId: number, accountId: number, choices: number[], apIds: (string | null)[] = []): Promise<ChatPoll | null> {
  const message = await chatMessageById(db, messageId);
  if (!message?.poll) return null;
  const statements = [db.prepare("DELETE FROM chat_poll_votes WHERE message_id = ? AND account_id = ?").bind(messageId, accountId)];
  choices.forEach((choice, i) =>
    statements.push(db.prepare("INSERT OR IGNORE INTO chat_poll_votes (message_id, account_id, choice, ap_id) VALUES (?, ?, ?, ?)").bind(messageId, accountId, choice, apIds[i] ?? null)),
  );
  await db.batch(statements);
  return recountChatPoll(db, messageId);
}

export async function recountChatPoll(db: D1Database, messageId: number): Promise<ChatPoll | null> {
  const message = await chatMessageById(db, messageId);
  if (!message?.poll) return null;
  const { results } = await db.prepare("SELECT choice, COUNT(*) AS n FROM chat_poll_votes WHERE message_id = ? GROUP BY choice").bind(messageId).all<{ choice: number; n: number }>();
  const voters = await db.prepare("SELECT COUNT(DISTINCT account_id) AS n FROM chat_poll_votes WHERE message_id = ?").bind(messageId).first<{ n: number }>();
  const poll: ChatPoll = {
    ...message.poll,
    options: message.poll.options.map((o, i) => ({ title: o.title, votes: results.find((r) => r.choice === i)?.n ?? 0 })),
    voters: voters?.n ?? 0,
  };
  await setChatPoll(db, messageId, poll);
  return poll;
}

/** A poll's counts as its host gives them (for a group elsewhere). */
export async function setChatPoll(db: D1Database, messageId: number, poll: ChatPoll): Promise<void> {
  await db.prepare("UPDATE chat_messages SET poll = ? WHERE id = ?").bind(JSON.stringify(poll), messageId).run();
}

/** Which options someone chose, in each of these polls. */
export async function chatPollChoices(db: D1Database, messageIds: number[], accountId: number): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (!messageIds.length) return out;
  const { results } = await db
    .prepare(`SELECT message_id, choice FROM chat_poll_votes WHERE account_id = ? AND message_id IN (SELECT value FROM json_each(?))`)
    .bind(accountId, JSON.stringify(messageIds))
    .all<{ message_id: number; choice: number }>();
  for (const r of results) out.set(r.message_id, [...(out.get(r.message_id) ?? []), r.choice]);
  return out;
}

// --- custom emoji ---------------------------------------------------------------

export async function chatEmojis(db: D1Database, serverId: number): Promise<ChatEmoji[]> {
  const { results } = await db
    .prepare("SELECT id, server_id, shortcode, url, ap_id FROM chat_emojis WHERE server_id = ? ORDER BY shortcode")
    .bind(serverId)
    .all<{ id: number; server_id: number; shortcode: string; url: string; ap_id: string | null }>();
  return results.map((r) => ({ id: r.id, serverId: r.server_id, shortcode: r.shortcode, url: r.url, apId: r.ap_id }));
}

export async function addChatEmoji(db: D1Database, serverId: number, shortcode: string, url: string, apId: string | null = null): Promise<boolean> {
  const result = await db
    .prepare("INSERT OR IGNORE INTO chat_emojis (server_id, shortcode, url, ap_id, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(serverId, shortcode, url, apId, now())
    .run();
  return (result.meta.changes ?? 0) > 0;
}

export async function removeChatEmoji(db: D1Database, serverId: number, shortcode: string): Promise<void> {
  await db.prepare("DELETE FROM chat_emojis WHERE server_id = ? AND shortcode = ?").bind(serverId, shortcode).run();
}

/** A copy's emoji, as its host lists them. */
export async function replaceChatEmojis(db: D1Database, serverId: number, emojis: { shortcode: string; url: string; apId: string | null }[]): Promise<void> {
  const statements = [db.prepare("DELETE FROM chat_emojis WHERE server_id = ?").bind(serverId)];
  for (const e of emojis.slice(0, 500)) {
    statements.push(db.prepare("INSERT OR IGNORE INTO chat_emojis (server_id, shortcode, url, ap_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(serverId, e.shortcode, e.url, e.apId, now()));
  }
  await db.batch(statements);
}

// --- private channels -----------------------------------------------------------

export async function setChatChannelPrivate(db: D1Database, channelId: number, isPrivate: boolean): Promise<void> {
  await db.prepare("UPDATE chat_channels SET private = ? WHERE id = ?").bind(isPrivate ? 1 : 0, channelId).run();
}

export async function chatChannelMemberIds(db: D1Database, channelId: number): Promise<number[]> {
  const { results } = await db.prepare("SELECT account_id FROM chat_channel_members WHERE channel_id = ?").bind(channelId).all<{ account_id: number }>();
  return results.map((r) => r.account_id);
}

export async function setChatChannelMember(db: D1Database, channelId: number, accountId: number, member: boolean): Promise<void> {
  await db
    .prepare(member ? "INSERT OR IGNORE INTO chat_channel_members (channel_id, account_id) VALUES (?, ?)" : "DELETE FROM chat_channel_members WHERE channel_id = ? AND account_id = ?")
    .bind(channelId, accountId)
    .run();
}

/** The private channels in these that someone may see: they're an admin, or were added. */
export async function visibleChannelIds(db: D1Database, accountId: number, channels: ChatChannel[], isAdmin: boolean): Promise<Set<number>> {
  const out = new Set(channels.filter((c) => !c.private || isAdmin).map((c) => c.id));
  const closed = channels.filter((c) => c.private && !isAdmin).map((c) => c.id);
  if (closed.length) {
    const { results } = await db
      .prepare(`SELECT channel_id FROM chat_channel_members WHERE account_id = ? AND channel_id IN (SELECT value FROM json_each(?))`)
      .bind(accountId, JSON.stringify(closed))
      .all<{ channel_id: number }>();
    for (const r of results) out.add(r.channel_id);
    // And the channels opened to a role they hold.
    const byRole = await db
      .prepare(
        `SELECT DISTINCT cr.channel_id FROM chat_channel_roles cr JOIN chat_member_roles mr ON mr.role_id = cr.role_id
         WHERE mr.account_id = ? AND cr.channel_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(accountId, JSON.stringify(closed))
      .all<{ channel_id: number }>();
    for (const r of byRole.results) out.add(r.channel_id);
  }
  return out;
}

/** Everyone a private channel is opened to: the people added, and those holding a role it's opened to. */
export async function chatChannelAccessIds(db: D1Database, channelId: number): Promise<number[]> {
  const { results } = await db
    .prepare(
      `SELECT account_id FROM chat_channel_members WHERE channel_id = ?
       UNION SELECT mr.account_id FROM chat_channel_roles cr JOIN chat_member_roles mr ON mr.role_id = cr.role_id WHERE cr.channel_id = ?`,
    )
    .bind(channelId, channelId)
    .all<{ account_id: number }>();
  return results.map((r) => r.account_id);
}

/** A vote on a copy's poll: kept, and added to the host's counts until its next Update replaces them. */
export async function voteRemoteChatPoll(db: D1Database, messageId: number, accountId: number, choices: number[], apIds: string[]): Promise<ChatPoll | null> {
  const message = await chatMessageById(db, messageId);
  if (!message?.poll) return null;
  await db.batch(
    choices.map((choice, i) =>
      db.prepare("INSERT OR IGNORE INTO chat_poll_votes (message_id, account_id, choice, ap_id) VALUES (?, ?, ?, ?)").bind(messageId, accountId, choice, apIds[i] ?? null),
    ),
  );
  const poll: ChatPoll = {
    ...message.poll,
    options: message.poll.options.map((o, i) => ({ title: o.title, votes: o.votes + (choices.includes(i) ? 1 : 0) })),
    voters: message.poll.voters + 1,
  };
  await setChatPoll(db, messageId, poll);
  return poll;
}

// --- webhooks -------------------------------------------------------------------

interface WebhookRow {
  id: number;
  server_id: number;
  channel_id: number;
  token: string;
  name: string;
  avatar_url: string | null;
  created_by: number;
  created_at: number;
}

const toWebhook = (r: WebhookRow): ChatWebhook => ({
  id: r.id,
  serverId: r.server_id,
  channelId: r.channel_id,
  token: r.token,
  name: r.name,
  avatarUrl: r.avatar_url,
  createdBy: r.created_by,
  createdAt: r.created_at,
});

export async function createChatWebhook(db: D1Database, w: { serverId: number; channelId: number; name: string; createdBy: number }): Promise<ChatWebhook> {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const row = await db
    .prepare("INSERT INTO chat_webhooks (server_id, channel_id, token, name, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *")
    .bind(w.serverId, w.channelId, token, w.name, w.createdBy, now())
    .first<WebhookRow>();
  return toWebhook(row!);
}

export async function chatWebhook(db: D1Database, id: number): Promise<ChatWebhook | null> {
  const row = await db.prepare("SELECT * FROM chat_webhooks WHERE id = ?").bind(id).first<WebhookRow>();
  return row ? toWebhook(row) : null;
}

export async function chatWebhooksOf(db: D1Database, serverId: number): Promise<ChatWebhook[]> {
  const { results } = await db.prepare("SELECT * FROM chat_webhooks WHERE server_id = ? ORDER BY id").bind(serverId).all<WebhookRow>();
  return results.map(toWebhook);
}

export async function deleteChatWebhook(db: D1Database, id: number): Promise<void> {
  await db.prepare("DELETE FROM chat_webhooks WHERE id = ?").bind(id).run();
}

// --- events -------------------------------------------------------------------

/** Something that happened in a server, for the people here watching it. */
export interface ChatEvent {
  serverId: number;
  /** message, message_updated, message_deleted, reaction, server, membership */
  type: string;
  channelId?: number;
  messageId?: number;
  /** Who did it, for typing. */
  by?: number;
  /** Only these people; every local member when absent. */
  accounts?: number[];
}

type ChatHook = (db: D1Database, event: ChatEvent) => Promise<void>;
const chatHooks: ChatHook[] = [];

/** Runs after each change in a chat server (streaming uses it). */
export function onChatEvent(hook: ChatHook): void {
  chatHooks.push(hook);
}

export async function emitChatEvent(db: D1Database, event: ChatEvent): Promise<void> {
  for (const hook of chatHooks) await hook(db, event).catch((error: unknown) => console.warn(JSON.stringify({ palm: "chat_hook_failed", error: String(error) })));
}

// --- roles ------------------------------------------------------------------------

export interface ChatGroupRole {
  id: number;
  serverId: number;
  uuid: string;
  apId: string;
  name: string;
  /** `#rrggbb`, or null for none. */
  color: string | null;
  /** Higher comes first. */
  position: number;
  /** Members holding it are listed apart. */
  hoist: boolean;
  mentionable: boolean;
  emoji: string | null;
}

export interface RemoteRole {
  apId: string;
  name: string;
  color: string | null;
  position: number;
  hoist: boolean;
  mentionable: boolean;
  emoji: string | null;
}

interface RoleRow {
  id: number;
  server_id: number;
  uuid: string;
  ap_id: string;
  name: string;
  color: string | null;
  position: number;
  hoist: number;
  mentionable: number;
  emoji: string | null;
}

const toRole = (r: RoleRow): ChatGroupRole => ({
  id: r.id,
  serverId: r.server_id,
  uuid: r.uuid,
  apId: r.ap_id,
  name: r.name,
  color: r.color,
  position: r.position,
  hoist: r.hoist === 1,
  mentionable: r.mentionable === 1,
  emoji: r.emoji,
});

export async function chatRoles(db: D1Database, serverId: number): Promise<ChatGroupRole[]> {
  const { results } = await db.prepare("SELECT * FROM chat_roles WHERE server_id = ? ORDER BY position DESC, id").bind(serverId).all<RoleRow>();
  return results.map(toRole);
}

export async function chatRoleById(db: D1Database, id: number): Promise<ChatGroupRole | null> {
  const row = await db.prepare("SELECT * FROM chat_roles WHERE id = ?").bind(id).first<RoleRow>();
  return row ? toRole(row) : null;
}

export async function createChatRole(
  db: D1Database,
  serverApId: string,
  serverId: number,
  r: { name: string; color: string | null; hoist?: boolean; mentionable?: boolean; emoji?: string | null },
): Promise<ChatGroupRole> {
  const uuid = crypto.randomUUID();
  const top = await db.prepare("SELECT MAX(position) AS p FROM chat_roles WHERE server_id = ?").bind(serverId).first<{ p: number | null }>();
  const row = await db
    .prepare(
      `INSERT INTO chat_roles (server_id, uuid, ap_id, name, color, position, hoist, mentionable, emoji, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    )
    .bind(serverId, uuid, `${serverApId}/roles/${uuid}`, r.name, r.color, (top?.p ?? 0) + 1, r.hoist ? 1 : 0, r.mentionable ? 1 : 0, r.emoji ?? null, now())
    .first<RoleRow>();
  return toRole(row!);
}

export async function updateChatRole(
  db: D1Database,
  id: number,
  r: { name?: string | undefined; color?: string | null | undefined; position?: number | undefined; hoist?: boolean | undefined; mentionable?: boolean | undefined },
): Promise<void> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (r.name !== undefined) (sets.push("name = ?"), binds.push(r.name));
  if (r.color !== undefined) (sets.push("color = ?"), binds.push(r.color));
  if (r.position !== undefined) (sets.push("position = ?"), binds.push(r.position));
  if (r.hoist !== undefined) (sets.push("hoist = ?"), binds.push(r.hoist ? 1 : 0));
  if (r.mentionable !== undefined) (sets.push("mentionable = ?"), binds.push(r.mentionable ? 1 : 0));
  if (!sets.length) return;
  await db.prepare(`UPDATE chat_roles SET ${sets.join(", ")} WHERE id = ?`).bind(...binds, id).run();
}

export async function deleteChatRole(db: D1Database, id: number): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM chat_member_roles WHERE role_id = ?").bind(id),
    db.prepare("DELETE FROM chat_channel_roles WHERE role_id = ?").bind(id),
    db.prepare("DELETE FROM chat_roles WHERE id = ?").bind(id),
  ]);
}

/** A copy's roles, as its Group lists them: kept by ID, the rest removed. */
export async function replaceChatRoles(db: D1Database, serverId: number, roles: RemoteRole[]): Promise<void> {
  const known = new Map((await chatRoles(db, serverId)).map((r) => [r.apId, r]));
  const seen = new Set<string>();
  for (const r of roles.slice(0, 250)) {
    seen.add(r.apId);
    const existing = known.get(r.apId);
    if (existing) {
      await db
        .prepare("UPDATE chat_roles SET name = ?, color = ?, position = ?, hoist = ?, mentionable = ?, emoji = ? WHERE id = ?")
        .bind(r.name, r.color, r.position, r.hoist ? 1 : 0, r.mentionable ? 1 : 0, r.emoji, existing.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO chat_roles (server_id, uuid, ap_id, name, color, position, hoist, mentionable, emoji, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (ap_id) DO NOTHING`,
        )
        .bind(serverId, r.apId.split("/").at(-1) ?? crypto.randomUUID(), r.apId, r.name, r.color, r.position, r.hoist ? 1 : 0, r.mentionable ? 1 : 0, r.emoji, now())
        .run();
    }
  }
  for (const [apId, r] of known) if (!seen.has(apId)) await deleteChatRole(db, r.id);
}

/** Each member's roles in a group, by account. */
export async function chatMemberRoleIds(db: D1Database, serverId: number, accountIds?: number[]): Promise<Map<number, number[]>> {
  const filter = accountIds?.length ? ` AND account_id IN (SELECT value FROM json_each(?))` : "";
  const { results } = await db
    .prepare(`SELECT account_id, role_id FROM chat_member_roles WHERE server_id = ?${filter}`)
    .bind(serverId, ...(accountIds?.length ? [JSON.stringify(accountIds)] : []))
    .all<{ account_id: number; role_id: number }>();
  const out = new Map<number, number[]>();
  for (const r of results) out.set(r.account_id, [...(out.get(r.account_id) ?? []), r.role_id]);
  return out;
}

/** Replaces a member's roles in a group. */
export async function setChatMemberRoles(db: D1Database, serverId: number, accountId: number, roleIds: number[]): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM chat_member_roles WHERE server_id = ? AND account_id = ?").bind(serverId, accountId),
    ...[...new Set(roleIds)].map((roleId) =>
      db.prepare("INSERT OR IGNORE INTO chat_member_roles (server_id, account_id, role_id) VALUES (?, ?, ?)").bind(serverId, accountId, roleId),
    ),
  ]);
}

export async function chatChannelRoleIds(db: D1Database, channelId: number): Promise<number[]> {
  const { results } = await db.prepare("SELECT role_id FROM chat_channel_roles WHERE channel_id = ?").bind(channelId).all<{ role_id: number }>();
  return results.map((r) => r.role_id);
}

export async function setChatChannelRole(db: D1Database, channelId: number, roleId: number, on: boolean): Promise<void> {
  await db
    .prepare(on ? "INSERT OR IGNORE INTO chat_channel_roles (channel_id, role_id) VALUES (?, ?)" : "DELETE FROM chat_channel_roles WHERE channel_id = ? AND role_id = ?")
    .bind(channelId, roleId)
    .run();
}

export async function setChatChannelEncrypted(db: D1Database, channelId: number, on: boolean): Promise<void> {
  await db.prepare("UPDATE chat_channels SET encrypted = ? WHERE id = ?").bind(on ? 1 : 0, channelId).run();
}

// --- end-to-end encryption: devices and keys ---------------------------------------

export interface ChatDevice {
  id: number;
  accountId: number;
  uuid: string;
  name: string;
  /** Public keys as JWK strings: ECDH (P-256) for wrapping keys, ECDSA (P-256) for signing. */
  ecdhKey: string;
  signingKey: string;
  createdAt: number;
  seenAt: number;
}

interface DeviceRow {
  id: number;
  account_id: number;
  uuid: string;
  name: string;
  ecdh_key: string;
  signing_key: string;
  created_at: number;
  seen_at: number;
  revoked: number;
}

const toDevice = (r: DeviceRow): ChatDevice => ({
  id: r.id,
  accountId: r.account_id,
  uuid: r.uuid,
  name: r.name,
  ecdhKey: r.ecdh_key,
  signingKey: r.signing_key,
  createdAt: r.created_at,
  seenAt: r.seen_at,
});

/** Registers a browser's public keys, or finds it again by its UUID. */
export async function registerChatDevice(
  db: D1Database,
  d: { accountId: number; uuid: string; name: string; ecdhKey: string; signingKey: string },
): Promise<ChatDevice | null> {
  const at = now();
  const row = await db
    .prepare(
      `INSERT INTO chat_devices (account_id, uuid, name, ecdh_key, signing_key, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (uuid) DO UPDATE SET seen_at = excluded.seen_at, name = excluded.name
       WHERE chat_devices.account_id = excluded.account_id AND chat_devices.ecdh_key = excluded.ecdh_key AND chat_devices.revoked = 0
       RETURNING *`,
    )
    .bind(d.accountId, d.uuid, d.name, d.ecdhKey, d.signingKey, at, at)
    .first<DeviceRow>();
  return row ? toDevice(row) : null;
}

export async function chatDevicesOf(db: D1Database, accountIds: number[]): Promise<ChatDevice[]> {
  if (!accountIds.length) return [];
  const ids = [...new Set(accountIds)];
  const { results } = await db
    .prepare(`SELECT * FROM chat_devices WHERE revoked = 0 AND account_id IN (SELECT value FROM json_each(?)) ORDER BY id`)
    .bind(JSON.stringify(ids))
    .all<DeviceRow>();
  return results.map(toDevice);
}

export async function chatDevicesByIds(db: D1Database, ids: number[]): Promise<Map<number, ChatDevice>> {
  if (!ids.length) return new Map();
  const unique = [...new Set(ids)];
  const { results } = await db.prepare(`SELECT * FROM chat_devices WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(unique)).all<DeviceRow>();
  return new Map(results.map((r) => [r.id, toDevice(r)]));
}

export async function chatDeviceByUuid(db: D1Database, uuid: string): Promise<ChatDevice | null> {
  const row = await db.prepare("SELECT * FROM chat_devices WHERE uuid = ? AND revoked = 0").bind(uuid).first<DeviceRow>();
  return row ? toDevice(row) : null;
}

/** Takes a device off: no new keys are wrapped for it, and its shares and requests go. */
export async function revokeChatDevice(db: D1Database, accountId: number, id: number): Promise<boolean> {
  const done = await db.prepare("UPDATE chat_devices SET revoked = 1 WHERE id = ? AND account_id = ? AND revoked = 0").bind(id, accountId).run();
  if (!done.meta.changes) return false;
  await db.batch([
    db.prepare("DELETE FROM chat_key_shares WHERE device_id = ?").bind(id),
    db.prepare("DELETE FROM chat_key_requests WHERE device_id = ?").bind(id),
  ]);
  return true;
}

export interface ChatKeyShare {
  session: string;
  channelId: number;
  deviceId: number;
  fromDevice: number;
  wrapped: string;
}

export async function putChatKeyShares(db: D1Database, shares: ChatKeyShare[]): Promise<void> {
  if (!shares.length) return;
  const at = now();
  const statements = shares.map((k) =>
    db
      .prepare(
        `INSERT INTO chat_key_shares (session, channel_id, device_id, from_device, wrapped, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (session, device_id) DO NOTHING`,
      )
      .bind(k.session, k.channelId, k.deviceId, k.fromDevice, k.wrapped, at),
  );
  // A share answers any request for it.
  statements.push(
    ...shares.map((k) => db.prepare("DELETE FROM chat_key_requests WHERE session = ? AND device_id = ?").bind(k.session, k.deviceId)),
  );
  for (let i = 0; i < statements.length; i += 50) await db.batch(statements.slice(i, i + 50));
}

/** The keys wrapped for a device, for the sessions asked about (or all of a channel's). */
export async function chatKeySharesFor(db: D1Database, deviceId: number, q: { sessions?: string[]; channelId?: number }): Promise<ChatKeyShare[]> {
  const sessions = (q.sessions ?? []).slice(0, 200);
  const where = sessions.length ? `session IN (SELECT value FROM json_each(?))` : "channel_id = ?";
  const { results } = await db
    .prepare(`SELECT * FROM chat_key_shares WHERE device_id = ? AND ${where} ORDER BY created_at DESC LIMIT 500`)
    .bind(deviceId, sessions.length ? JSON.stringify(sessions) : (q.channelId ?? -1))
    .all<{ session: string; channel_id: number; device_id: number; from_device: number; wrapped: string }>();
  return results.map((r) => ({ session: r.session, channelId: r.channel_id, deviceId: r.device_id, fromDevice: r.from_device, wrapped: r.wrapped }));
}

export async function requestChatKeys(db: D1Database, deviceId: number, channelId: number, sessions: string[]): Promise<void> {
  const at = now();
  const statements = sessions.slice(0, 100).map((s) =>
    db.prepare("INSERT OR IGNORE INTO chat_key_requests (session, channel_id, device_id, created_at) VALUES (?, ?, ?, ?)").bind(s, channelId, deviceId, at),
  );
  if (statements.length) await db.batch(statements);
}

/** Open requests in channels, for sessions any of the given devices holds. */
export async function chatKeyRequestsFor(
  db: D1Database,
  holderDevice: number,
  channelIds: number[],
): Promise<{ session: string; channelId: number; deviceId: number }[]> {
  if (!channelIds.length) return [];
  const { results } = await db
    .prepare(
      `SELECT r.session, r.channel_id, r.device_id FROM chat_key_requests r
       JOIN chat_key_shares k ON k.session = r.session AND k.device_id = ?
       WHERE r.channel_id IN (SELECT value FROM json_each(?)) AND r.device_id != ? LIMIT 200`,
    )
    .bind(holderDevice, JSON.stringify(channelIds), holderDevice)
    .all<{ session: string; channel_id: number; device_id: number }>();
  return results.map((r) => ({ session: r.session, channelId: r.channel_id, deviceId: r.device_id }));
}

/** Old messages of groups hosted elsewhere, which their hosts keep: removed here after `days`. */
export async function pruneRemoteChat(db: D1Database, days: number, limit = 2000): Promise<number> {
  const before = now() - days * 86400;
  const ids = (
    await db
      .prepare(
        `SELECT m.id FROM chat_messages m JOIN chat_servers s ON s.id = m.server_id
         WHERE s.local = 0 AND m.created_at < ? AND m.pinned_at IS NULL LIMIT ?`,
      )
      .bind(before, limit)
      .all<{ id: number }>()
  ).results.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const list = chunk.map(() => "?").join(", ");
    await db.batch([
      db.prepare(`DELETE FROM chat_reactions WHERE message_id IN (${list})`).bind(...chunk),
      db.prepare(`DELETE FROM chat_mentions WHERE message_id IN (${list})`).bind(...chunk),
      db.prepare(`DELETE FROM chat_poll_votes WHERE message_id IN (${list})`).bind(...chunk),
      db.prepare(`DELETE FROM chat_messages WHERE id IN (${list})`).bind(...chunk),
    ]);
  }
  return ids.length;
}

// --- stickers ---------------------------------------------------------------------

export interface ChatSticker {
  id: number;
  serverId: number;
  uuid: string;
  name: string;
  description: string;
  url: string;
  mediaType: string;
  width: number | null;
  height: number | null;
}

interface StickerRow {
  id: number;
  server_id: number;
  uuid: string;
  name: string;
  description: string;
  url: string;
  media_type: string;
  width: number | null;
  height: number | null;
}

const toSticker = (r: StickerRow): ChatSticker => ({
  id: r.id,
  serverId: r.server_id,
  uuid: r.uuid,
  name: r.name,
  description: r.description,
  url: r.url,
  mediaType: r.media_type,
  width: r.width,
  height: r.height,
});

export async function chatStickers(db: D1Database, serverId: number): Promise<ChatSticker[]> {
  const { results } = await db.prepare("SELECT * FROM chat_stickers WHERE server_id = ? ORDER BY id").bind(serverId).all<StickerRow>();
  return results.map(toSticker);
}

export async function chatStickerById(db: D1Database, id: number): Promise<ChatSticker | null> {
  const row = await db.prepare("SELECT * FROM chat_stickers WHERE id = ?").bind(id).first<StickerRow>();
  return row ? toSticker(row) : null;
}

export async function addChatSticker(
  db: D1Database,
  s: { serverId: number; name: string; description: string; url: string; mediaType: string; width: number | null; height: number | null },
): Promise<ChatSticker> {
  const row = await db
    .prepare("INSERT INTO chat_stickers (server_id, uuid, name, description, url, media_type, width, height, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *")
    .bind(s.serverId, crypto.randomUUID(), s.name, s.description, s.url, s.mediaType, s.width, s.height, now())
    .first<StickerRow>();
  return toSticker(row!);
}

export async function removeChatSticker(db: D1Database, serverId: number, id: number): Promise<boolean> {
  const done = await db.prepare("DELETE FROM chat_stickers WHERE id = ? AND server_id = ?").bind(id, serverId).run();
  return done.meta.changes > 0;
}

/** The text channel a group's notices go to: its first, as Harmony's default system channel. */
export async function chatSystemChannel(db: D1Database, serverId: number): Promise<ChatChannel | null> {
  return (await chatChannelsOf(db, serverId)).find((c) => c.kind === "text" && !c.private && !c.encrypted) ?? null;
}

/** A notice's text, as Harmony writes it for readers without the extension. */
export function chatNoticeText(system: ChatSystem, names: { subject?: string | null; actor?: string | null }): string {
  const subject = names.subject || "Someone";
  const actor = names.actor || system.actorName || "Someone";
  const reason = system.reason ? `: ${system.reason}` : "";
  switch (system.type) {
    case "member_join":
      return `${subject} joined the server`;
    case "member_leave":
      return `${subject} left the server`;
    case "member_kick":
      return names.actor ? `${subject} was kicked by ${actor}${reason}` : `${subject} was kicked${reason}`;
    case "member_ban":
      return names.actor ? `${subject} was banned by ${actor}${reason}` : `${subject} was banned${reason}`;
    case "thread_created":
      return `${actor} started a thread: ${system.threadName || "a thread"}`;
    case "channel_encryption_enabled":
      return `${actor} turned on end-to-end encryption`;
    case "channel_encryption_disabled":
      return `${actor} turned off end-to-end encryption`;
    default:
      return "System notice";
  }
}

/**
 * Posts a notice in a group hosted here: in `channelId`, or its system channel.
 * The caller sends it on (a chat_message task) when it's one Harmony delivers live.
 */
export async function postChatNotice(
  db: D1Database,
  server: ChatServer,
  system: ChatSystem,
  names: { subject?: string | null; actor?: string | null },
  channelId?: number,
): Promise<ChatMessage | null> {
  const channel = channelId !== undefined ? await chatChannelById(db, channelId) : await chatSystemChannel(db, server.id);
  if (!channel) return null;
  const text = chatNoticeText(system, names);
  const html = `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
  return createChatMessage(db, {
    apId: `https://${server.domain}/messages/${crypto.randomUUID()}`,
    serverId: server.id,
    channelId: channel.id,
    accountId: 0,
    source: text,
    contentHtml: html,
    system,
  });
}
