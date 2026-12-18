/**
 * Chat: the servers someone is in (palm's /api/palm/v1/chat), and their
 * direct messages (Mastodon's conversations, read and sent through the
 * Pixelfed app's chat endpoints, which palm answers for any app).
 *
 * Changes arrive on the streaming object's palm:chat stream when the server
 * has one; without it the list and open channels are polled.
 */
import { ApiError, type MAccount, type MStatus } from "./api.ts";
import { auth } from "./auth.svelte.ts";

export interface ChatAccount {
  id: string;
  username: string;
  acct: string;
  display_name: string;
  avatar: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  channel_id: string;
  server_id: string;
  uri: string;
  account: ChatAccount | null;
  content: string;
  text: string;
  attachments: {
    url: string;
    type: string;
    description: string | null;
    width: number | null;
    height: number | null;
    sticker?: { name: string; description: string } | null;
  }[];
  /** A notice with no author: someone joined, left, was removed, started a thread. */
  system?: {
    type: string;
    subject: ChatAccount | null;
    actor: ChatAccount | null;
    actor_name: string | null;
    reason: string | null;
    thread_name: string | null;
  } | null;
  reply_to: { id: string; account: { acct: string; display_name: string } | null; text: string; deleted: boolean } | null;
  reactions: { emoji: string; count: number; me: boolean }[];
  mentions_me: boolean;
  /** Posted by a webhook (or bridge), under the name it gave. */
  webhook: boolean;
  pinned_at: string | null;
  thread: ChatThread | null;
  poll: ChatPoll | null;
  /** End-to-end encrypted: `envelope` holds it for browsers here; null when it came from another instance. */
  encrypted?: boolean;
  envelope?: Envelope | null;
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  mine: boolean;
}

export interface ChatThread {
  id: string;
  name: string;
  channel_id: string;
  parent_id: string | null;
  count: number;
  last_at: string | null;
}

export interface ChatPoll {
  options: { title: string; votes: number }[];
  multiple: boolean;
  ends_at: string | null;
  expired: boolean;
  voters: number;
  /** The options the signed-in person picked. */
  voted: number[];
}

export interface Envelope {
  v: 1;
  s: string;
  n: number;
  d: number;
  iv: string;
  ct: string;
  sig: string;
}

export interface ChatRole {
  id: string;
  name: string;
  color: string | null;
  position: number;
  hoist: boolean;
  mentionable: boolean;
  emoji: string | null;
}

export interface ChatDevice {
  id: string;
  account_id: string;
  name: string;
  ecdh_key: string;
  signing_key: string;
  created_at: string;
  seen_at: string;
}

export interface ChatEmoji {
  shortcode: string;
  url: string;
}

export interface ChatChannel {
  id: string;
  server_id: string;
  name: string;
  kind: "text" | "category" | "voice";
  topic: string | null;
  category_id: string | null;
  position: number;
  /** Only the group's admins and the people added can see it. */
  private?: boolean;
  /** End-to-end encrypted (on this instance, or on the group's own). */
  encrypted?: boolean;
  role_ids?: string[];
  url: string;
  unread?: number;
  mentions?: number;
  last_read_id?: string;
  last_message?: ChatMessage | null;
}

export interface ChatServer {
  id: string;
  uuid: string;
  url: string;
  local: boolean;
  domain: string;
  handle: string;
  name: string;
  description: string | null;
  icon: string | null;
  public: boolean;
  member_count: number;
  role: "owner" | "admin" | "member" | null;
  state: "pending" | "active" | null;
  can_manage: boolean;
  channels: ChatChannel[];
}

export interface ChatServerFull extends ChatServer {
  emojis: ChatEmoji[];
  roles: ChatRole[];
  members: { account: ChatAccount | null; role: string; role_ids?: string[]; joined_at: string | null }[];
  invites: { code: string; url: string; uses: number; max_uses: number | null; expires_at: string | null }[];
}

export interface MConversation {
  id: string;
  unread: boolean;
  accounts: MAccount[];
  last_status: MStatus | null;
}

/** A direct message as the Pixelfed chat endpoints give it. */
export interface DirectMessage {
  id: string;
  isAuthor: boolean;
  type: string;
  text: string;
  media: string | null;
  created_at: string;
  /** The message it answers (palm's own field). */
  in_reply_to_id?: string | null;
}

export interface DirectThread {
  id: string;
  name: string;
  username: string;
  avatar: string;
  url: string;
  roles?: { id: string; name: string; color: string }[];
  messages: DirectMessage[];
}

export interface ChatEvent {
  server_id: string;
  type: string;
  channel_id?: string;
  message_id?: string;
  by?: string;
}

type Query = Record<string, string | number | undefined>;

async function call<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const headers: Record<string, string> = {};
  if (auth.current) headers.authorization = `Bearer ${auth.current.token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body === undefined ? null : JSON.stringify(body) });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? `palm answered ${res.status}`);
  return data as T;
}

const BASE = "/api/palm/v1/chat";

export const chatApi = {
  list: () => call<{ servers: ChatServer[] }>("GET", BASE),
  directory: () => call<{ servers: ChatServer[] }>("GET", `${BASE}/directory`),
  server: (id: string) => call<ChatServerFull>("GET", `${BASE}/servers/${id}`),
  serverByUuid: (uuid: string) => call<ChatServerFull>("GET", `${BASE}/servers/uuid/${uuid}`),
  create: (s: { name: string; slug?: string; description?: string; public: boolean }) => call<ChatServerFull>("POST", `${BASE}/servers`, s),
  update: (id: string, s: { name?: string; description?: string | null; public?: boolean; icon_url?: string | null }) => call<ChatServerFull>("PATCH", `${BASE}/servers/${id}`, s),
  remove: (id: string) => call<null>("DELETE", `${BASE}/servers/${id}`),
  leave: (id: string) => call<null>("POST", `${BASE}/servers/${id}/leave`),
  join: (query: string) => call<ChatServerFull>("POST", `${BASE}/join`, { query }),
  invite: (code: string) => call<{ code: string; server: ChatServer }>("GET", `${BASE}/invites/${encodeURIComponent(code)}`),
  makeInvite: (id: string, opts: { max_uses?: number | null; expires_in?: number | null } = {}) =>
    call<ChatServerFull["invites"][number]>("POST", `${BASE}/servers/${id}/invites`, opts),
  revokeInvite: (code: string) => call<null>("DELETE", `${BASE}/invites/${encodeURIComponent(code)}`),
  member: (id: string, accountId: string, action: "kick" | "ban" | "unban" | "admin" | "member") =>
    call<ChatServerFull>("POST", `${BASE}/servers/${id}/members/${accountId}`, { action }),
  addChannel: (id: string, c: { name: string; kind?: "text" | "category"; topic?: string; private?: boolean }) => call<ChatChannel>("POST", `${BASE}/servers/${id}/channels`, c),
  editChannel: (id: string, c: { name?: string; topic?: string | null; position?: number; private?: boolean; encrypted?: boolean }) => call<ChatChannel>("PATCH", `${BASE}/channels/${id}`, c),
  removeChannel: (id: string) => call<null>("DELETE", `${BASE}/channels/${id}`),
  messages: (channel: string, q: { before?: string; after?: string; limit?: number } = {}) =>
    call<{ messages: ChatMessage[] }>("GET", `${BASE}/channels/${channel}/messages`, undefined, q),
  send: (channel: string, m: NewMessage) => call<ChatMessage>("POST", `${BASE}/channels/${channel}/messages`, m),
  startThread: (messageId: string, name?: string) => call<ChatThread>("POST", `${BASE}/messages/${messageId}/thread`, name ? { name } : {}),
  threadInfo: (id: string) => call<ChatThread & { parent: ChatMessage | null }>("GET", `${BASE}/threads/${id}`),
  threadMessages: (id: string, q: { before?: string; after?: string; limit?: number } = {}) =>
    call<{ messages: ChatMessage[] }>("GET", `${BASE}/threads/${id}/messages`, undefined, q),
  sendThread: (id: string, m: NewMessage) => call<ChatMessage>("POST", `${BASE}/threads/${id}/messages`, m),
  vote: (messageId: string, choices: number[]) => call<ChatMessage>("POST", `${BASE}/messages/${messageId}/votes`, { choices }),
  emojis: (id: string) => call<ChatEmoji[]>("GET", `${BASE}/servers/${id}/emojis`),
  addEmoji: (id: string, shortcode: string, mediaId: string) => call<ChatEmoji[]>("POST", `${BASE}/servers/${id}/emojis`, { shortcode, media_id: mediaId }),
  removeEmoji: (id: string, shortcode: string) => call<null>("DELETE", `${BASE}/servers/${id}/emojis/${encodeURIComponent(shortcode)}`),
  addRole: (id: string, r: { name: string; color?: string | null }) => call<ChatRole>("POST", `${BASE}/servers/${id}/roles`, r),
  editRole: (id: string, r: { name?: string; color?: string | null; position?: number; hoist?: boolean }) => call<ChatRole>("PATCH", `${BASE}/roles/${id}`, r),
  removeRole: (id: string) => call<null>("DELETE", `${BASE}/roles/${id}`),
  memberRoles: (id: string, accountId: string, roleIds: string[]) => call<ChatServerFull>("PUT", `${BASE}/servers/${id}/members/${accountId}/roles`, { role_ids: roleIds }),
  channelRole: (channel: string, roleId: string, on: boolean) => call<null>(on ? "POST" : "DELETE", `${BASE}/channels/${channel}/roles/${roleId}`),
  sendEnvelope: (target: { channel?: string; thread?: string }, m: { envelope: Envelope; reply_to?: string; mentions?: string[] }) =>
    call<ChatMessage>("POST", target.thread ? `${BASE}/threads/${target.thread}/messages` : `${BASE}/channels/${target.channel}/messages`, m),
  editEnvelope: (id: string, envelope: Envelope) => call<ChatMessage>("PATCH", `${BASE}/messages/${id}`, { envelope }),
  registerDevice: (d: { uuid: string; name: string; ecdh_key: JsonWebKey; signing_key: JsonWebKey }) => call<ChatDevice>("POST", `${BASE}/devices`, d),
  myDevices: () => call<ChatDevice[]>("GET", `${BASE}/devices`),
  devicesByIds: (ids: string[]) => call<ChatDevice[]>("GET", `${BASE}/devices`, undefined, { ids: ids.join(",") }),
  removeDevice: (id: string) => call<null>("DELETE", `${BASE}/devices/${id}`),
  channelDevices: (channel: string) => call<ChatDevice[]>("GET", `${BASE}/channels/${channel}/devices`),
  putKeys: (channel: string, device: string, shares: { session: string; device_id: string; wrapped: string }[]) =>
    call<{ stored: number }>("POST", `${BASE}/channels/${channel}/keys`, { device, shares }),
  keys: (channel: string, device: string, sessions: string[]) =>
    call<{ session: string; wrapped: string; from_device: ChatDevice | null }[]>("GET", `${BASE}/channels/${channel}/keys`, undefined, { device, sessions: sessions.join(",") }),
  requestKeys: (channel: string, device: string, sessions: string[]) => call<null>("POST", `${BASE}/channels/${channel}/keys/requests`, { device, sessions }),
  keyRequests: (device: string) => call<{ session: string; channel_id: string; device: ChatDevice }[]>("GET", `${BASE}/keys/requests`, undefined, { device }),
  stickers: (id: string) => call<ChatSticker[]>("GET", `${BASE}/servers/${id}/stickers`),
  addSticker: (id: string, s: { name: string; description: string; media_id: string }) => call<ChatSticker>("POST", `${BASE}/servers/${id}/stickers`, s),
  removeSticker: (id: string, sticker: string) => call<null>("DELETE", `${BASE}/servers/${id}/stickers/${sticker}`),
  channelMembers: (channel: string) => call<ChatAccount[]>("GET", `${BASE}/channels/${channel}/members`),
  channelMember: (channel: string, accountId: string, on: boolean) => call<null>(on ? "POST" : "DELETE", `${BASE}/channels/${channel}/members/${accountId}`),
  read: (channel: string, lastId: string) => call<null>("POST", `${BASE}/channels/${channel}/read`, { last_id: lastId }),
  edit: (id: string, content: string) => call<ChatMessage>("PATCH", `${BASE}/messages/${id}`, { content }),
  del: (id: string) => call<null>("DELETE", `${BASE}/messages/${id}`),
  react: (id: string, emoji: string) => call<ChatMessage>("POST", `${BASE}/messages/${id}/reactions`, { emoji }),
  pins: (channel: string) => call<{ messages: ChatMessage[] }>("GET", `${BASE}/channels/${channel}/pins`),
  pin: (id: string, on: boolean) => call<ChatMessage>(on ? "POST" : "DELETE", `${BASE}/messages/${id}/pin`),
  webhooks: (id: string) => call<{ id: string; channel_id: string; name: string; url: string }[]>("GET", `${BASE}/servers/${id}/webhooks`),
  addWebhook: (channel: string, name: string) => call<{ id: string; channel_id: string; name: string; url: string }>("POST", `${BASE}/channels/${channel}/webhooks`, { name }),
  removeWebhook: (id: string) => call<null>("DELETE", `${BASE}/webhooks/${id}`),
  typing: (channel: string) => call<null>("POST", `${BASE}/channels/${channel}/typing`),
  unreact: (id: string, emoji: string) => call<ChatMessage>("DELETE", `${BASE}/messages/${id}/reactions`, undefined, { emoji }),
  // Direct messages.
  conversations: () => call<MConversation[]>("GET", "/api/v1/conversations", undefined, { limit: 40 }),
  conversationRead: (id: string) => call<unknown>("POST", `/api/v1/conversations/${id}/read`),
  thread: (accountId: string, q: { max_id?: string; min_id?: string } = {}) => call<DirectThread>("GET", "/api/v1.1/direct/thread", undefined, { pid: accountId, ...q }),
  sendDirect: (accountId: string, message: string, replyTo?: string) =>
    call<DirectMessage>("POST", "/api/v1.1/direct/thread/send", { to_id: accountId, message, type: "text", ...(replyTo ? { in_reply_to_id: replyTo } : {}) }),
  deleteDirect: (id: string) => call<unknown>("DELETE", "/api/v1.1/direct/thread/message", undefined, { id }),
  findPeople: (q: string) => call<MAccount[]>("GET", "/api/v1/accounts/search", undefined, { q, limit: 8, resolve: "true" }),
};

export interface NewMessage {
  content: string;
  reply_to?: string;
  media_ids?: string[];
  poll?: { options: string[]; multiple?: boolean; expires_in?: number | null };
  sticker_id?: string;
}

export interface ChatSticker {
  id: string;
  name: string;
  description: string;
  url: string;
  width: number | null;
  height: number | null;
}

/** A notice's words, in palm's: "group" where Harmony says "server". */
export function noticeText(m: Pick<ChatMessage, "system" | "text">): string {
  const sys = m.system;
  if (!sys) return m.text;
  const subject = sys.subject?.display_name ?? "Someone";
  const actor = sys.actor?.display_name ?? sys.actor_name ?? "Someone";
  const reason = sys.reason ? `: ${sys.reason}` : "";
  switch (sys.type) {
    case "member_join":
      return `${subject} joined the group`;
    case "member_leave":
      return `${subject} left the group`;
    case "member_kick":
      return sys.actor || sys.actor_name ? `${subject} was removed by ${actor}${reason}` : `${subject} was removed${reason}`;
    case "member_ban":
      return sys.actor || sys.actor_name ? `${subject} was banned by ${actor}${reason}` : `${subject} was banned${reason}`;
    case "thread_created":
      return `${actor} started a thread: ${sys.thread_name ?? "a thread"}`;
    case "channel_encryption_enabled":
      return `${actor} turned on end-to-end encryption`;
    case "channel_encryption_disabled":
      return `${actor} turned off end-to-end encryption`;
    case "channel_voice_encryption_enabled":
      return `${actor} turned on end-to-end encryption for calls`;
    case "channel_voice_encryption_disabled":
      return `${actor} turned off end-to-end encryption for calls`;
    default:
      return m.text;
  }
}

/** Puts a group's custom emoji (`:shortcode:`) into a message's HTML, outside code. */
export function withEmoji(html: string, emojis: ChatEmoji[]): string {
  if (!emojis.length || !html.includes(":")) return html;
  const known = new Map(emojis.map((e) => [e.shortcode, e.url]));
  return html
    .split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<[^>]+>)/)
    .map((part) =>
      part.startsWith("<")
        ? part
        : part.replace(/:([A-Za-z0-9_]{2,32}):/g, (all, code: string) => {
            const url = known.get(code);
            return url ? `<img class="emoji" src="${url.replace(/"/g, "&quot;")}" alt=":${code}:" title=":${code}:">` : all;
          }),
    )
    .join("");
}

class Chat {
  servers = $state<ChatServer[]>([]);
  conversations = $state<MConversation[]>([]);
  loaded = $state(false);
  /** Whether changes arrive as they happen (the streaming socket is open). */
  live = $state(false);
  unread = $derived(
    this.servers.reduce((n, s) => n + s.channels.reduce((m, c) => m + (c.unread ?? 0), 0), 0) + this.conversations.filter((c) => c.unread).length,
  );

  #listeners = new Set<(e: ChatEvent) => void>();
  #socket: WebSocket | null = null;
  #retry = 0;
  #poll: ReturnType<typeof setInterval> | null = null;
  #refreshing: Promise<void> | null = null;
  #again = false;
  #account: string | null = null;

  /** Loads the list again; calls while one is running ask for one more after it. */
  refresh(): Promise<void> {
    if (this.#refreshing) {
      this.#again = true;
      return this.#refreshing;
    }
    this.#refreshing = (async () => {
      try {
        const [list, conversations] = await Promise.all([chatApi.list(), chatApi.conversations().catch(() => [] as MConversation[])]);
        this.servers = list.servers;
        this.conversations = conversations;
        this.loaded = true;
      } catch {
        // Signed out or offline: the list stays as it was.
      } finally {
        this.#refreshing = null;
        if (this.#again) {
          this.#again = false;
          void this.refresh();
        }
      }
    })();
    return this.#refreshing;
  }

  on(listener: (e: ChatEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Marks a channel read up to a message, here and on the server. */
  markRead(channelId: string, messageId: string) {
    for (const s of this.servers) {
      const ch = s.channels.find((c) => c.id === channelId);
      if (ch && Number(messageId) > Number(ch.last_read_id ?? 0)) {
        ch.unread = 0;
        ch.mentions = 0;
        ch.last_read_id = messageId;
      }
    }
    void chatApi.read(channelId, messageId).catch(() => undefined);
  }

  /** Starts listening for the signed-in person (again, after switching accounts). */
  start() {
    const who = auth.current?.id ?? null;
    if (who === this.#account) return;
    this.stop();
    this.#account = who;
    this.servers = [];
    this.conversations = [];
    this.loaded = false;
    if (!who) return;
    void this.refresh();
    this.#connect();
    // Without a socket, the list is read now and then; with one, rarely (DMs aren't streamed).
    this.#poll = setInterval(() => {
      if (document.visibilityState === "visible") void this.refresh();
    }, 30_000);
  }

  stop() {
    this.#socket?.close();
    this.#socket = null;
    this.live = false;
    if (this.#poll) clearInterval(this.#poll);
    this.#poll = null;
    this.#account = null;
  }

  #connect() {
    const token = auth.current?.token;
    if (!token || typeof WebSocket === "undefined") return;
    const url = `${location.protocol === "http:" ? "ws" : "wss"}://${location.host}/api/v1/streaming?stream=palm:chat`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url, token);
    } catch {
      return;
    }
    this.#socket = socket;
    socket.onopen = () => {
      this.live = true;
      this.#retry = 0;
    };
    socket.onmessage = (m) => {
      try {
        const data = JSON.parse(String(m.data)) as { event?: string; payload?: string };
        if (data.event !== "palm.chat" || !data.payload) return;
        const event = JSON.parse(data.payload) as ChatEvent;
        for (const listener of this.#listeners) listener(event);
        // Typing changes nothing in the list.
        if (event.type !== "typing") void this.refresh();
      } catch {
        // Not ours.
      }
    };
    socket.onclose = () => {
      if (this.#socket !== socket) return;
      this.live = false;
      this.#socket = null;
      // Back off, up to a couple of minutes; a server without streaming stays polled.
      const wait = Math.min(120_000, 2_000 * 2 ** this.#retry++);
      setTimeout(() => {
        if (this.#account && !this.#socket) this.#connect();
      }, wait);
    };
  }
}

export const chat = new Chat();

/** A name as a readable path part: lowercase words joined by hyphens. */
const pathName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/**
 * A chat page's address: /chat/{server}/{channel}/{server-name}/{channel-name}.
 * The IDs find it; the names are only there to read, and the app ignores them.
 */
export function chatHref(server: Pick<ChatServer, "id" | "name">, channel?: Pick<ChatChannel, "id" | "name"> | null): string {
  const serverName = pathName(server.name) || "server";
  if (!channel) return `/chat/${server.id}/${encodeURIComponent(serverName)}`;
  return `/chat/${server.id}/${channel.id}/${encodeURIComponent(serverName)}/${encodeURIComponent(pathName(channel.name) || "channel")}`;
}
