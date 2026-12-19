import { signRequest } from "@fedify/fedify/sig";
import { htmlToText, sanitizeHtml, textToHtml, urls, type FederationTask, type RequestContext } from "@palm/core";
import {
  accountByApId,
  accountByHandle,
  accountById,
  actorKeys,
  addChatMember,
  addChatReaction,
  blockedDomains,
  chatChannelByApId,
  chatChannelById,
  chatChannelsOf,
  chatRoles,
  postChatNotice,
  chatChannelAccessIds,
  chatMemberRoleIds,
  setChatMemberRoles,
  chatHostIsMember,
  chatInvite,
  chatMember,
  chatMemberByJoin,
  chatMemberHosts,
  chatMembers,
  chatMentionedIds,
  chatChannelMemberIds,
  chatEmojis,
  chatThreadByApId,
  chatThreadById,
  createChatThread,
  recountChatPoll,
  replaceChatEmojis,
  setChatPoll,
  type ChatPoll,
  type ChatSystem,
  type ChatThread,
  publicChatServers,
  setChatMentions,
  setChatPinned,
  accountsByIds,
  chatMessageByApId,
  chatMessageById,
  chatReactionByApId,
  chatServerByApId,
  chatServerById,
  chatServerByUuid,
  createChatMessage,
  deleteChatMessage,
  deleteChatServer,
  editChatMessage,
  emitChatEvent,
  inviteUsable,
  isBannedFromChat,
  localChatMemberIds,
  localChatServerBySlug,
  removeChatMember,
  removeChatReaction,
  setChatMemberState,
  upsertRemoteChatServer,
  useChatInvite,
  type Account,
  type ChannelKind,
  type ChatAttachment,
  type ChatChannel,
  type ChatMessage,
  type ChatServer,
  type RemoteChannel,
} from "@palm/db";
import { importJwkCached } from "./keys.ts";
import { ensureAccount } from "./remote.ts";
import { contextsFor, logProblem } from "./shared.ts";
import { verifySignature } from "./signature.ts";

/**
 * Chat servers over ActivityPub, in Harmony's format (mony.lol), so palm and
 * Harmony instances can host servers for each other's people.
 *
 * - A server is a Group at /servers/{uuid} on the instance that hosts it,
 *   with `harmony:type: ChatServer` and its channels listed inline.
 *   Channels aren't actors.
 * - Joining: a person's instance sends `Join` to the Group's inbox (with
 *   `harmony:inviteCode` for a private server); the Group answers `Accept`
 *   or `Reject` to the person.
 * - Messages: a member's instance sends `Create`/`Update`/`Delete` of a
 *   Note (its `context` the channel) and `Like`/`Undo` reactions to the
 *   Group's inbox. The host checks them and relays each as an `Announce`
 *   from the Group to the other member instances, at their copy's inbox
 *   (`https://{instance}/servers/{uuid}/inbox`), never back to the sender.
 * - Changes to the server go out as an `Update` of the Group; removing
 *   someone is a `Remove` from the members collection.
 *
 * palm hosts servers here with the person who made one as its owner, and
 * signs as the Group with a copy of the owner's key (as it does for
 * PeerTube channels): key generation is too slow for the Worker. These
 * activities aren't Fedify's, so they're built, signed and checked here,
 * before Fedify sees a delivery (see index.ts). Voice and video aren't
 * carried: they run on the host's own media server.
 */

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | null => (typeof v === "string" ? v : isObject(v) && typeof v.id === "string" ? v.id : null);
const typesOf = (v: unknown): string[] => {
  if (!isObject(v)) return [];
  const t = v.type;
  return (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === "string").map((x) => x.replace(/^(as|harmony):/, ""));
};
const typeOf = (v: unknown): string | null => typesOf(v)[0] ?? null;
const hostOf = (url: string | null | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
};
/** A Harmony property, compacted (`harmony:x`) or not. */
const h = (o: Json, key: string): unknown => o[`harmony:${key}`] ?? o[key];
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);

export const HARMONY_NS = "https://mony.lol/ns#";

/** Whether a `harmony:serverId` names this group: Harmony sends its UUID (palm before 0.29 sent its URL). */
const namesServer = (value: string | null, server: ChatServer) => value === null || value === server.uuid || value === server.apId;

/** A message's text as Harmony's message parts. */
const textParts = (text: string) => [{ type: "text", text }];

/** Harmony's message parts as plain text, Markdown links kept; files, stickers, polls and cards are carried elsewhere. */
function partsText(parts: unknown[]): string {
  let out = "";
  for (const p of parts.slice(0, 500)) {
    if (!isObject(p)) continue;
    switch (p.type) {
      case "text":
        if (p.cardFallback !== true) out += str(p.text) ?? "";
        break;
      case "url": {
        const url = str(p.url) ?? "";
        const label = str(p.label);
        out += label ? `[${label}](${url})` : url;
        break;
      }
      case "mention":
        out += `@${str(p.username) ?? ""}${str(p.domain) && p.isLocal !== true ? `@${p.domain}` : ""}`;
        break;
      case "role_mention":
        out += `@${str(p.roleName) ?? "role"}`;
        break;
      case "emoji": {
        const e = isObject(p.emoji) ? p.emoji : {};
        out += `:${str(e.name)?.replace(/^:|:$/g, "") ?? "emoji"}:`;
        break;
      }
      case "hashtag":
        out += `#${str(p.name) ?? ""}`;
        break;
      case "channel_mention":
        out += `#${str(p.name) ?? ""}`;
        break;
    }
  }
  return out;
}

const ENCRYPTED_TEXT = "🔒 Encrypted message";

/** Harmony's notice types (harmony:system.type). */
const SYSTEM_TYPES = new Set([
  "member_join",
  "member_leave",
  "member_kick",
  "member_ban",
  "thread_created",
  "channel_encryption_enabled",
  "channel_encryption_disabled",
  "channel_voice_encryption_enabled",
  "channel_voice_encryption_disabled",
]);
/** The notices the Group sends as they happen; the rest only show on the host. */
const LIVE_SYSTEM_TYPES = new Set(["member_join", "member_leave", "member_kick", "member_ban"]);

const httpUrl = (v: unknown) => (typeof v === "string" && /^https?:\/\//.test(v) && v.length <= 2048 ? v : null);

/** A notice's harmony:system, checked; null for an ordinary message. */
function readSystem(note: Json): ChatSystem | null {
  const sys = h(note, "system");
  if (!isObject(sys) || typeof sys.type !== "string" || !SYSTEM_TYPES.has(sys.type)) return null;
  return {
    type: sys.type,
    subject: httpUrl(sys.subject),
    actor: httpUrl(sys.actor),
    actorName: str(sys.actorName)?.slice(0, 100) ?? null,
    reason: str(sys.reason)?.slice(0, 512) ?? null,
    thread: httpUrl(sys.thread),
    threadName: str(sys.threadName)?.slice(0, 100) ?? null,
  };
}

/** A sticker as Harmony's two message parts: the sticker, then its image as a file. */
function stickerParts(a: ChatAttachment): Json[] {
  const s = a.sticker!;
  const size = { ...(a.width ? { width: a.width } : {}), ...(a.height ? { height: a.height } : {}) };
  return [
    { type: "sticker", id: s.id, url: a.url, name: s.name.slice(0, 30), description: s.description.slice(0, 300), mimeType: a.mediaType, ...size },
    { type: "file", fileType: "image", url: a.url, fileName: s.name, altText: s.description, stickerId: s.id, mimeType: a.mediaType, ...size },
  ];
}

/** The first well-formed sticker part in a message's parts. */
function readSticker(parts: unknown): (ChatAttachment & { sticker: NonNullable<ChatAttachment["sticker"]> }) | null {
  for (const p of listOf(parts)) {
    if (!isObject(p) || p.type !== "sticker") continue;
    const id = str(p.id);
    const url = httpUrl(p.url);
    const name = str(p.name)?.trim().slice(0, 30);
    const description = str(p.description)?.trim().slice(0, 300);
    if (!id || id.length > 200 || !url || !/^https:/.test(url) || !name || !description) continue;
    return {
      url,
      mediaType: str(p.mimeType) ?? "image/png",
      name: description,
      width: typeof p.width === "number" ? p.width : null,
      height: typeof p.height === "number" ? p.height : null,
      sticker: { id, name, description },
    };
  }
  return null;
}

const CONTEXT = [
  "https://www.w3.org/ns/activitystreams",
  "https://w3id.org/security/v1",
  {
    harmony: HARMONY_NS,
    toot: "http://joinmastodon.org/ns#",
    discoverable: "toot:discoverable",
    manuallyApprovesFollowers: "as:manuallyApprovesFollowers",
    Emoji: "toot:Emoji",
  },
];

const AP_TYPE = "application/activity+json";
const AP_ACCEPT = 'application/activity+json, application/ld+json; profile="https://www.w3.org/ns/activitystreams"';

const SERVER_PATH = /^\/servers\/([0-9A-Za-z-]{8,64})(?:\/(inbox|members|outbox|followers|channels\/([0-9A-Za-z-]{8,64})))?$/;
const GROUP_PATH = /^\/servers\/[0-9A-Za-z-]{8,64}$/;
const MESSAGE_PATH = /^\/messages\/([0-9A-Za-z-]{8,64})$/;
const INVITE_PATH = /^\/api\/federation\/invites\/([0-9A-Za-z_-]{4,64})$/;
const DIRECTORY_PATH = "/servers/directory";

/** Paths this module answers (for ActivityPub requests and deliveries; browsers get the web app). */
export const isChatPath = (path: string) => path === DIRECTORY_PATH || SERVER_PATH.test(path) || MESSAGE_PATH.test(path) || INVITE_PATH.test(path);

/**
 * Whether a delivery to a person's or the shared inbox is chat: from a chat
 * server (a Group at /servers/...), or a channel message its host's own
 * members send themselves (Harmony sends those from the author, naming the
 * server in the Note's serverId).
 */
export function isChatDelivery(activity: Json): boolean {
  const actor = idOf(activity.actor);
  if (!actor) return false;
  try {
    if (GROUP_PATH.test(new URL(actor).pathname)) return true;
  } catch {
    return false;
  }
  return chatServerIdOf(activity) !== null;
}

/** The server a member's own Create or Update of a channel message names (its UUID). */
function chatServerIdOf(activity: Json): string | null {
  const type = typeOf(activity);
  const note = isObject(activity.object) ? activity.object : null;
  if ((type !== "Create" && type !== "Update") || !note || typeOf(note) !== "Note") return null;
  const id = str(h(note, "serverId"));
  return id && /^[0-9A-Za-z-]{8,64}$/.test(id) ? id : null;
}

// --- keys and sending -----------------------------------------------------------

interface Signer {
  keyId: string;
  privateKey: CryptoKey;
}

async function rsaOf(db: D1Database, accountId: number): Promise<{ publicJwk: JsonWebKey; privateJwk: JsonWebKey } | null> {
  return (await actorKeys(db, accountId)).find((k) => k.algorithm === "RSASSA-PKCS1-v1_5") ?? null;
}

async function personSigner(db: D1Database, account: Account): Promise<Signer | null> {
  const rsa = await rsaOf(db, account.id);
  if (!rsa) return null;
  return { keyId: `${urls.user(account.domain, account.username)}#main-key`, privateKey: await importJwkCached(rsa.privateJwk, "private") };
}

/** A server here signs with its owner's key, under its own key ID. */
async function groupSigner(db: D1Database, server: ChatServer): Promise<Signer | null> {
  if (!server.local || server.ownerId === null) return null;
  const rsa = await rsaOf(db, server.ownerId);
  if (!rsa) return null;
  return { keyId: `${server.apId}#main-key`, privateKey: await importJwkCached(rsa.privateJwk, "private") };
}

const pemCache = new Map<string, string>();

async function groupPublicKeyPem(db: D1Database, server: ChatServer): Promise<string | null> {
  if (server.ownerId === null) return null;
  const rsa = await rsaOf(db, server.ownerId);
  if (!rsa) return null;
  const cacheKey = JSON.stringify(rsa.publicJwk);
  const known = pemCache.get(cacheKey);
  if (known) return known;
  const key = await importJwkCached(rsa.publicJwk, "public");
  const spki = new Uint8Array((await crypto.subtle.exportKey("spki", key)) as ArrayBuffer);
  let binary = "";
  for (const b of spki) binary += String.fromCharCode(b);
  const b64 = btoa(binary).replace(/(.{64})/g, "$1\n");
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64}${b64.endsWith("\n") ? "" : "\n"}-----END PUBLIC KEY-----\n`;
  pemCache.set(cacheKey, pem);
  return pem;
}

/** Deliveries in this run that failed in a way worth trying again (network, 429, 5xx). */
let transientFailures = 0;

/** Signs and posts one activity. A refusal or failure is logged, not thrown: the rest still go. */
async function deliver(inbox: string, activity: Json, signer: Signer): Promise<boolean> {
  const body = JSON.stringify({ "@context": CONTEXT, ...activity });
  const request = await signRequest(
    new Request(inbox, { method: "POST", headers: { "content-type": AP_TYPE, accept: AP_TYPE }, body }),
    signer.privateKey,
    new URL(signer.keyId),
    { spec: "draft-cavage-http-signatures-12", body: new TextEncoder().encode(body).buffer as ArrayBuffer },
  );
  const res = await fetch(request).catch((error: unknown) => {
    logProblem("chat_delivery_failed", { inbox, type: activity.type, error: String(error) });
    return null;
  });
  if (res && !res.ok) logProblem("chat_delivery_refused", { inbox, type: activity.type, status: res.status });
  if (!res || res.status === 429 || res.status >= 500) transientFailures++;
  await res?.body?.cancel().catch(() => undefined);
  return !!res?.ok;
}

/** A signed GET, as a member reading a server that only shows members its channels. */
async function signedGet(url: string, signer: Signer | null): Promise<Json | null> {
  let request = new Request(url, { headers: { accept: AP_ACCEPT } });
  if (signer) request = await signRequest(request, signer.privateKey, new URL(signer.keyId), { spec: "draft-cavage-http-signatures-12" });
  const res = await fetch(request, { redirect: "follow", signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res?.ok) {
    await res?.body?.cancel().catch(() => undefined);
    return null;
  }
  const doc = (await res.json().catch(() => null)) as unknown;
  return isObject(doc) ? doc : null;
}

const copyInbox = (host: string, server: ChatServer) => `https://${host}/servers/${server.uuid}/inbox`;

// --- documents ------------------------------------------------------------------

function channelObject(channel: ChatChannel, channels: ChatChannel[]): Json {
  const category = channel.categoryId ? channels.find((c) => c.id === channel.categoryId) : undefined;
  const kind = channel.kind === "category" ? "Category" : channel.kind === "voice" ? "VoiceChannel" : "TextChannel";
  return {
    type: `harmony:${kind}`,
    id: channel.apId,
    localId: channel.uuid,
    name: channel.name,
    position: channel.position,
    order: channel.position,
    category: category?.apId ?? null,
    categoryId: category?.uuid ?? null,
    description: channel.topic ?? "",
    channelType: channel.kind,
    ...(channel.private ? { "harmony:private": true } : {}),
    ...(channel.encrypted || channel.voiceEncrypted
      ? { "harmony:encryption": { ...(channel.encrypted ? { messages: true } : {}), ...(channel.voiceEncrypted && channel.kind === "voice" ? { voice: true } : {}) } }
      : {}),
    ...(channel.kind === "category"
      ? {}
      : { "harmony:pins": { type: "OrderedCollection", id: `${channel.apId}/pins`, totalItems: 0 } }),
  };
}

/** A server hosted here as its Group. `full` adds what only readers see: its channels. */
export async function groupObject(ctx: RequestContext, server: ChatServer, full: boolean): Promise<Json> {
  const db = ctx.bindings.DB;
  const owner = server.ownerId !== null ? await accountById(db, server.ownerId) : null;
  const pem = await groupPublicKeyPem(db, server);
  const base: Json = {
    "@context": CONTEXT,
    id: server.apId,
    type: "Group",
    "harmony:type": "ChatServer",
    preferredUsername: server.slug,
    name: server.name,
    inbox: `${server.apId}/inbox`,
    discoverable: full && server.public,
    manuallyApprovesFollowers: !full,
    ...(pem ? { publicKey: { id: `${server.apId}#main-key`, owner: server.apId, publicKeyPem: pem } } : {}),
  };
  if (!full) return base;
  const channels = await chatChannelsOf(db, server.id);
  return {
    ...base,
    summary: server.description ?? "",
    url: `https://${server.domain}/servers/${server.uuid}`,
    outbox: `${server.apId}/outbox`,
    members: `${server.apId}/members`,
    followers: `${server.apId}/followers`,
    endpoints: { sharedInbox: urls.inbox(server.domain) },
    attributedTo: owner ? urls.user(owner.domain, owner.username) : undefined,
    published: new Date(server.createdAt * 1000).toISOString(),
    updated: new Date(server.updatedAt * 1000).toISOString(),
    ...(server.iconUrl ? { icon: { type: "Image", url: server.iconUrl } } : {}),
    "harmony:memberCount": server.memberCount,
    "harmony:public": server.public,
    "harmony:federationEnabled": true,
    "harmony:polls": true,
    "harmony:channels": channels.map((c) => channelObject(c, channels)),
    "harmony:roles": (await chatRoles(db, server.id)).map((role) => ({
      type: "harmony:Role",
      id: role.apId,
      name: role.name,
      color: role.color,
      position: role.position,
      hoist: role.hoist,
      mentionable: role.mentionable,
      ...(role.emoji ? { unicodeEmoji: role.emoji } : {}),
    })),
    "harmony:emojis": (await chatEmojis(db, server.id)).map((e) => ({
      type: "Emoji",
      id: e.apId ?? `${server.apId}/emojis/${e.shortcode}`,
      name: `:${e.shortcode}:`,
      icon: { type: "Image", url: e.url },
    })),
  };
}

const attachmentObject = (a: ChatAttachment): Json => ({
  // A sticker's image is a Document named by its description, as Harmony sends it.
  type: a.sticker ? "Document" : a.mediaType.startsWith("image/") ? "Image" : a.mediaType.startsWith("video/") ? "Video" : "Document",
  // A recorded clip, as Harmony marks voice messages.
  ...(a.mediaType.startsWith("audio/") ? { "harmony:voiceMessage": { duration: null } } : {}),
  mediaType: a.mediaType,
  url: a.url,
  name: a.sticker ? a.sticker.description : (a.name ?? ""),
  ...(a.width ? { width: a.width } : {}),
  ...(a.height ? { height: a.height } : {}),
});

/** A message as Harmony's channel Note. */
export async function noteObject(db: D1Database, message: ChatMessage, author: Account | null, server: ChatServer, channel: ChatChannel): Promise<Json> {
  const reply = message.replyTo ? await chatMessageById(db, message.replyTo) : null;
  const mentionedIds = (await chatMentionedIds(db, [message.id])).get(message.id) ?? [];
  const thread = message.threadId ? await chatThreadById(db, message.threadId) : null;
  const parent = thread?.parentId ? await chatMessageById(db, thread.parentId) : null;
  const poll = message.encrypted ? null : message.poll;
  const mentioned = [...(await accountsByIds(db, mentionedIds)).values()];
  // A webhook's message (or a notice) here is the Group's, naming its author, as Harmony sends them.
  const byGroup = server.local && (message.webhookId !== null || message.system !== null);
  // Encrypted: only browsers here can read it; other instances show the lock.
  const text = message.encrypted ? ENCRYPTED_TEXT : poll ? [`📊 ${message.source}`, ...poll.options.map((o, i) => `${i + 1}. ${o.title}`)].join("\n") : message.source;
  const html = message.encrypted ? `<p>${ENCRYPTED_TEXT}</p>` : poll ? textToHtml(text) : message.contentHtml;
  return {
    id: message.apId,
    type: "Note",
    ...(poll ? { "harmony:poll": { type: "Question", name: message.source.slice(0, 300), ...pollFields(poll) } } : {}),
    ...(thread ? { "harmony:threadId": thread.apId, ...(parent ? { "harmony:parentMessageId": parent.apId } : {}) } : {}),
    ...(message.encrypted ? { "harmony:encrypted": true } : {}),
    attributedTo: byGroup || !author ? server.apId : (author.apId ?? urls.user(author.domain, author.username)),
    content: html,
    "harmony:rawContent": [
      ...message.attachments.filter((a) => a.sticker).slice(0, 1).flatMap(stickerParts),
      ...(text ? textParts(text) : []),
    ],
    source: { content: text, mediaType: "text/plain" },
    context: channel.apId,
    "harmony:serverId": server.uuid,
    "harmony:serverName": server.name,
    "harmony:channelName": channel.name,
    "harmony:channelType": "text",
    to: [`${server.apId}/members`],
    published: new Date(message.createdAt * 1000).toISOString(),
    ...(message.editedAt ? { updated: new Date(message.editedAt * 1000).toISOString() } : {}),
    ...(reply ? { inReplyTo: reply.apId } : {}),
    ...(message.attachments.length ? { attachment: message.attachments.map(attachmentObject) } : {}),
    ...(mentioned.length
      ? {
          tag: mentioned.map((a) => ({
            type: "Mention",
            href: a.apId ?? urls.user(a.domain, a.username),
            name: `@${a.username}@${a.domain}`,
          })),
        }
      : {}),
    ...(message.pinnedAt ? { "harmony:pinnedAt": new Date(message.pinnedAt * 1000).toISOString() } : {}),
    // A webhook's (or bridge's) message, posted under another name.
    ...(message.system
      ? {
          "harmony:system": Object.fromEntries(Object.entries(message.system).filter(([, v]) => v !== null && v !== undefined)),
        }
      : {}),
    ...(byGroup && message.authorName && !message.system
      ? { "harmony:author": { kind: "webhook", id: String(message.webhookId), name: message.authorName.slice(0, 100), ...(message.authorAvatar ? { icon: message.authorAvatar } : {}) } }
      : {}),
  };
}

/** A poll's options and counts, as a Question carries them. */
function pollFields(poll: ChatPoll): Json {
  const options = poll.options.map((o) => ({ type: "Note", name: o.title, replies: { type: "Collection", totalItems: o.votes } }));
  const ended = poll.endsAt !== null && poll.endsAt * 1000 < Date.now();
  return {
    [poll.multiple ? "anyOf" : "oneOf"]: options,
    votersCount: poll.voters,
    ...(poll.endsAt ? { endTime: new Date(poll.endsAt * 1000).toISOString() } : {}),
    ...(ended ? { closed: new Date(poll.endsAt! * 1000).toISOString() } : {}),
  };
}

/** A Question's options and counts, as palm keeps a poll. */
function readPoll(note: Json): ChatPoll | null {
  const inner = h(note, "poll");
  if (isObject(inner)) note = inner;
  else if (typeOf(note) !== "Question") return null;
  const multiple = Array.isArray(note.anyOf);
  const raw = (multiple ? note.anyOf : note.oneOf) as unknown;
  const options = listOf(raw)
    .filter(isObject)
    .slice(0, 10)
    .map((o) => ({ title: (str(o.name) ?? "").slice(0, 100), votes: isObject(o.replies) && typeof o.replies.totalItems === "number" ? o.replies.totalItems : 0 }));
  if (options.length < 2) return null;
  const ends = Date.parse(str(note.endTime) ?? str(note.closed) ?? "");
  return { options, multiple, endsAt: Number.isFinite(ends) ? Math.floor(ends / 1000) : null, voters: typeof note.votersCount === "number" ? note.votersCount : 0 };
}

/** A thread as Harmony's ChatThread. */
async function threadObject(db: D1Database, thread: ChatThread, server: ChatServer): Promise<Json | null> {
  const [channel, parent, creator] = await Promise.all([
    chatChannelById(db, thread.channelId),
    thread.parentId ? chatMessageById(db, thread.parentId) : Promise.resolve(null),
    accountById(db, thread.createdBy),
  ]);
  if (!channel || !creator) return null;
  return {
    id: thread.apId,
    type: "ChatThread",
    name: thread.name,
    context: channel.apId,
    ...(parent ? { inReplyTo: parent.apId } : {}),
    attributedTo: creator.apId ?? urls.user(creator.domain, creator.username),
    published: new Date(thread.createdAt * 1000).toISOString(),
    archived: thread.archived,
    locked: false,
    "harmony:serverId": server.uuid,
    "harmony:serverName": server.name,
    "harmony:channelId": channel.uuid,
    "harmony:channelName": channel.name,
    ...(parent ? {} : { "harmony:standalone": true }),
    to: [`${server.apId}/members`],
  };
}

/** Whether a Note answers a poll: a vote, which names an option and says nothing else. */
const isVote = (note: Json) => typeOf(note) === "Note" && !!str(note.name) && !!idOf(note.inReplyTo) && !str(note.content);
const isMessageObject = (o: Json) => typeOf(o) === "Note" || typeOf(o) === "Question";

// --- serving --------------------------------------------------------------------

const apJson = (body: unknown, cache = "private, no-store") =>
  new Response(JSON.stringify(body), { headers: { "content-type": `${AP_TYPE}; charset=utf-8`, "cache-control": cache, vary: "accept, signature" } });
const jsonError = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });
const wantsActivityJson = (request: Request) => /activity\+json|ld\+json/.test(request.headers.get("accept") ?? "");

/** Whether a GET was signed by someone on an instance with a member of the server. */
async function readerIsMember(ctx: RequestContext, request: Request, server: ChatServer): Promise<boolean> {
  if (!request.headers.has("signature")) return false;
  const signer = await verifySignature(ctx.bindings.DB, request, "", { body: false }).catch(() => null);
  const host = hostOf(signer);
  if (!host) return false;
  if (ctx.config.domains.some((d) => d.domain.toLowerCase() === host)) return true;
  return chatHostIsMember(ctx.bindings.DB, server.id, host);
}

/**
 * Answers chat paths: the Group and its collections and channels, messages,
 * deliveries to a Group's inbox (hosted here, or a copy of one elsewhere),
 * and invite previews. Returns null for what belongs to the web app (a
 * browser on a server's page).
 */
export async function serveChat(request: Request, ctx: RequestContext): Promise<Response | null> {
  const url = new URL(request.url);
  const db = ctx.bindings.DB;
  const invite = INVITE_PATH.exec(url.pathname);
  if (invite && request.method === "GET") return invitePreview(ctx, invite[1]!);
  if (url.pathname === DIRECTORY_PATH) {
    if (request.method !== "GET" || !wantsActivityJson(request)) return null;
    return apJson(await directory(ctx), "public, max-age=300");
  }
  const message = MESSAGE_PATH.exec(url.pathname);
  if (message) {
    if (request.method !== "GET" || !wantsActivityJson(request)) return null;
    const found = await chatMessageByApId(db, urls.chatMessage(ctx.domain.domain, message[1]!));
    if (!found || found.deleted) return jsonError(404, "not_found");
    const [server, channel, author] = await Promise.all([chatServerById(db, found.serverId), chatChannelById(db, found.channelId), accountById(db, found.accountId)]);
    // A notice has no author: it's the Group's.
    if (!server || !channel || (!author && !found.system)) return jsonError(404, "not_found");
    if (!server.public && !(await readerIsMember(ctx, request, server))) return jsonError(404, "not_found");
    return apJson({ "@context": CONTEXT, ...(await noteObject(db, found, author, server, channel)) });
  }
  const match = SERVER_PATH.exec(url.pathname);
  if (!match) return null;
  const [, uuid, sub, channelUuid] = match;
  if (sub === "inbox") {
    if (request.method !== "POST") return jsonError(405, "method_not_allowed");
    const body = await request.text();
    let activity: unknown;
    try {
      activity = JSON.parse(body);
    } catch {
      return jsonError(400, "bad_json");
    }
    if (!isObject(activity)) return jsonError(400, "bad_json");
    const server = await chatServerByUuid(db, uuid!);
    if (!server) return jsonError(404, "not_found");
    return receiveChat(ctx, request, body, activity, server);
  }
  if (request.method !== "GET" || !wantsActivityJson(request)) return null;
  const server = await chatServerByUuid(db, uuid!, ctx.domain.domain);
  if (!server?.local) return jsonError(404, "not_found");
  const reader = server.public || (await readerIsMember(ctx, request, server));
  if (!sub) return apJson(await groupObject(ctx, server, reader), reader ? "public, max-age=60" : "private, no-store");
  if (sub === "outbox" || sub === "followers") {
    return apJson({ "@context": CONTEXT, id: `${server.apId}/${sub}`, type: "OrderedCollection", totalItems: 0, orderedItems: [] });
  }
  if (!reader) return jsonError(404, "not_found");
  if (sub === "members") {
    const members = await chatMembers(db, server.id, 500);
    const items = members.map((m) => m.apId ?? urls.user(m.domain, m.username));
    return apJson({ "@context": CONTEXT, id: `${server.apId}/members`, type: "OrderedCollection", totalItems: items.length, orderedItems: items });
  }
  if (channelUuid) {
    const channels = await chatChannelsOf(db, server.id);
    const channel = channels.find((c) => c.uuid === channelUuid);
    if (!channel) return jsonError(404, "not_found");
    return apJson({ "@context": CONTEXT, ...channelObject(channel, channels) });
  }
  return jsonError(404, "not_found");
}

/** The public groups hosted here, as Harmony's server directory: a collection other instances list. */
async function directory(ctx: RequestContext): Promise<Json> {
  const servers = await publicChatServers(ctx.bindings.DB, ctx.domain.domain, 200);
  const items = servers.map((s) => ({
    id: s.apId,
    type: "Group",
    "harmony:type": "ChatServer",
    preferredUsername: s.slug,
    name: s.name,
    summary: s.description ?? "",
    ...(s.iconUrl ? { icon: { type: "Image", url: s.iconUrl } } : {}),
    "harmony:memberCount": s.memberCount,
    "harmony:public": true,
    "harmony:federationEnabled": true,
  }));
  return { "@context": CONTEXT, id: `https://${ctx.domain.domain}${DIRECTORY_PATH}`, type: "OrderedCollection", totalItems: items.length, orderedItems: items };
}

/** GET /api/federation/invites/{code}: what an invite link leads to, as Harmony previews them. */
async function invitePreview(ctx: RequestContext, code: string): Promise<Response> {
  const db = ctx.bindings.DB;
  const invite = await chatInvite(db, code);
  const server = invite ? await chatServerById(db, invite.serverId) : null;
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" };
  if (!invite || !server?.local || !inviteUsable(invite)) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers });
  return new Response(
    JSON.stringify({
      code,
      serverId: server.apId,
      server: {
        id: server.apId,
        uuid: server.uuid,
        name: server.name,
        slug: server.slug,
        description: server.description,
        icon: server.iconUrl,
        memberCount: server.memberCount,
        public: server.public,
        host: server.domain,
      },
      expiresAt: invite.expiresAt ? new Date(invite.expiresAt * 1000).toISOString() : null,
    }),
    { headers },
  );
}

/** WebFinger for a server here by its name (`acct:name@domain`), when no person or community has it. */
export async function chatWebFinger(request: Request, ctx: RequestContext): Promise<Response | null> {
  const resource = new URL(request.url).searchParams.get("resource") ?? "";
  const m = /^acct:!?([^@]+)@(.+)$/.exec(resource);
  if (!m || m[2]!.toLowerCase() !== ctx.domain.domain.toLowerCase()) return null;
  const server = await localChatServerBySlug(ctx.bindings.DB, ctx.domain.domain, m[1]!);
  if (!server) return null;
  return new Response(
    JSON.stringify({
      subject: `acct:${server.slug}@${server.domain}`,
      aliases: [server.apId],
      links: [{ rel: "self", type: AP_TYPE, href: server.apId }],
    }),
    { headers: { "content-type": "application/jrd+json", "access-control-allow-origin": "*" } },
  );
}

// --- receiving ------------------------------------------------------------------

const accepted = () => new Response(null, { status: 202 });

async function isBlocked(db: D1Database, host: string): Promise<boolean> {
  const blocked = await blockedDomains(db);
  return blocked.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * A delivery from a chat server's world: to a Group hosted here (from a
 * member's instance), or to a copy of one hosted elsewhere (from its Group).
 * `server` is the one whose inbox it came to, or null when it came to a
 * person's or the shared inbox (then it's from a Group, found by its actor).
 */
export async function receiveChat(ctx: RequestContext, request: Request, body: string, activity: Json, server: ChatServer | null): Promise<Response> {
  const db = ctx.bindings.DB;
  const signer = await verifySignature(db, request, body).catch(() => null);
  if (!signer) return jsonError(401, "signature");
  const signerHost = hostOf(signer)!;
  if (await isBlocked(db, signerHost)) return accepted();
  const actor = idOf(activity.actor);
  if (!server && actor) server = await chatServerByApId(db, actor);
  // A message the host's own member sent us directly: the server is named in the Note.
  const named = !server ? chatServerIdOf(activity) : null;
  if (named) server = await chatServerByApId(db, `https://${signerHost}/servers/${named}`);
  if (!server) return accepted();
  try {
    if (server.local) await asHost(ctx, server, activity, signer);
    // A copy hears from its Group, signed with the Group's own key.
    else if (signer === server.apId) await asMember(ctx, server, activity);
    // Or from one of the host's own members, signing their own message.
    else if (named && actor === signer && hostOf(server.apId) === signerHost) await relayed(ctx, server, activity);
  } catch (error) {
    logProblem("chat_receive_failed", { type: typeOf(activity), server: server.apId, error: String(error) });
  }
  return accepted();
}

/** The person behind an actor ID, fetched if palm hasn't met them. */
async function personFor(ctx: RequestContext, apId: string): Promise<Account | null> {
  const db = ctx.bindings.DB;
  if (ctx.config.domains.some((d) => d.domain.toLowerCase() === hostOf(apId))) {
    const name = /\/users\/([^/]+)$/.exec(new URL(apId).pathname)?.[1];
    if (!name) return null;
    const found = await accountByHandle(db, decodeURIComponent(name), hostOf(apId)!);
    return found && !found.apId ? found : null;
  }
  const known = await accountByApId(db, apId);
  if (known) return known;
  const { people } = await contextsFor(ctx);
  return ensureAccount(people, new URL(apId)).catch(() => null);
}

/** A received Note's text, attachments and reply, as palm keeps them. */
async function readNote(
  db: D1Database,
  note: Json,
  localHosts: string[] = [],
): Promise<{
  source: string;
  html: string;
  attachments: ChatAttachment[];
  replyTo: number | null;
  mentions: number[];
  authorName: string | null;
  authorAvatar: string | null;
  threadId: number | null;
  poll: ChatPoll | null;
  encrypted: boolean;
}> {
  const encrypted = h(note, "encrypted") === true;
  const poll = encrypted ? null : readPoll(note);
  const rawValue = h(note, "rawContent");
  const raw = Array.isArray(rawValue) ? partsText(rawValue) : str(rawValue);
  const content = str(note.content) ?? "";
  // A poll's text spells it out for software without polls; palm shows the question.
  const question = poll ? str(isObject(h(note, "poll")) ? (h(note, "poll") as Json).name : null) : null;
  const plainHtml = encrypted ? "" : question !== null ? textToHtml(question) : raw !== null && Array.isArray(rawValue) ? textToHtml(raw) : content ? sanitizeHtml(content) : textToHtml(raw ?? "");
  // Custom emoji (`:shortcode:`, or `:shortcode@host:` from another server) as
  // the images the message's Emoji tags and emoji parts name.
  const emojiImages = new Map<string, string>();
  for (const t of listOf(note.tag)) {
    if (!isObject(t) || typeOf(t) !== "Emoji") continue;
    const url = isObject(t.icon) ? str(t.icon.url) : null;
    const name = str(t.name)?.replace(/^:|:$/g, "");
    if (name && url && /^https:\/\//.test(url)) emojiImages.set(name, url);
  }
  for (const p of Array.isArray(rawValue) ? rawValue : []) {
    const e = isObject(p) && p.type === "emoji" && isObject(p.emoji) ? p.emoji : null;
    const name = str(e?.name)?.replace(/^:|:$/g, "");
    const url = str(e?.url) ?? str(e?.icon);
    if (name && url && /^https:\/\//.test(url) && !emojiImages.has(name)) emojiImages.set(name, url);
  }
  const attr = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const html = emojiImages.size
    ? plainHtml.replace(/:([A-Za-z0-9_+-]{1,64}(?:@[A-Za-z0-9.-]+)?):/g, (m, name: string) => {
        const url = emojiImages.get(name);
        return url ? `<img class="emoji" src="${attr(url)}" alt=":${attr(name)}:">` : m;
      })
    : plainHtml;
  const source = encrypted ? "" : (question ?? raw ?? htmlToText(content)).slice(0, 8000);
  const attachments: ChatAttachment[] = [];
  for (const a of listOf(note.attachment).slice(0, 10)) {
    if (!isObject(a)) continue;
    const url = idOf(a.url) ?? (isObject(a.url) ? str(a.url.href) : null) ?? str(a.href);
    if (!url || !/^https:\/\//.test(url)) continue;
    const kind = typeOf(a);
    const voice = h(a, "voiceMessage") !== undefined;
    const mediaType = str(a.mediaType) ?? (kind === "Image" ? "image/jpeg" : kind === "Video" ? "video/mp4" : kind === "Audio" || voice ? "audio/mpeg" : "application/octet-stream");
    attachments.push({ url, mediaType, name: str(a.name), width: typeof a.width === "number" ? a.width : null, height: typeof a.height === "number" ? a.height : null });
  }
  // A sticker: its image is kept as the sticker, not as a picture beside it.
  const sticker = Array.isArray(rawValue) ? readSticker(rawValue) : null;
  if (sticker) {
    const at = attachments.findIndex((a) => a.url === sticker.url);
    if (at >= 0) attachments.splice(at, 1);
    attachments.unshift(sticker);
  }
  const inReplyTo = idOf(note.inReplyTo) ?? str(h(note, "parentMessageId"));
  const reply = inReplyTo ? await chatMessageByApId(db, inReplyTo) : null;
  // Mentions of people here (others' are theirs to count).
  const mentions: number[] = [];
  for (const t of listOf(note.tag).slice(0, 20)) {
    if (!isObject(t) || typeOf(t) !== "Mention") continue;
    const href = idOf(t.href);
    const host = hostOf(href);
    if (!href || !host) continue;
    if (localHosts.includes(host)) {
      const name = /\/users\/([^/]+)$/.exec(new URL(href).pathname)?.[1];
      const found = name ? await accountByHandle(db, decodeURIComponent(name), host) : null;
      if (found && !found.apId) mentions.push(found.id);
    } else {
      const found = await accountByApId(db, href);
      if (found) mentions.push(found.id);
    }
  }
  // A bot's, webhook's or bridged message: Harmony's harmony:author (palm before 0.29 sent harmony:webhook).
  const hook = h(note, "author") ?? h(note, "webhook");
  const authorName = isObject(hook) && typeof hook.name === "string" ? hook.name.slice(0, 100) : null;
  const icon = isObject(hook) ? (str(hook.icon) ?? str(hook.avatar)) : null;
  const avatar = icon && /^https:\/\//.test(icon) && icon.length <= 2048 ? icon : null;
  const threadApId = str(h(note, "threadId"));
  const thread = threadApId ? await chatThreadByApId(db, threadApId) : null;
  return {
    source,
    html,
    attachments: encrypted ? [] : attachments,
    replyTo: reply?.id ?? null,
    mentions,
    authorName,
    authorAvatar: authorName ? avatar : null,
    threadId: thread?.id ?? null,
    poll,
    encrypted,
  };
}

const reactionEmoji = (activity: Json): string => {
  const content = str(activity.content) ?? str(activity._misskey_reaction) ?? str(h(activity, "emoji"));
  const trimmed = content?.trim().slice(0, 64);
  return trimmed || "❤️";
};
const REACTIONS = new Set(["Like", "EmojiReact", "EmojiReaction"]);

/** Handles a delivery to a server hosted here. */
async function asHost(ctx: RequestContext, server: ChatServer, activity: Json, signer: string): Promise<void> {
  const db = ctx.bindings.DB;
  const type = typeOf(activity);
  const actor = idOf(activity.actor);
  if (!actor) return;
  const signerHost = hostOf(signer)!;
  // Deletes come signed by the sender's copy of the server; everything else by the person.
  if (type !== "Delete" && signer !== actor) return;

  if (type === "Join") {
    if (idOf(activity.object) !== server.apId) return;
    const person = await personFor(ctx, actor);
    if (!person || person.banned) return;
    const signerGroup = await groupSigner(db, server);
    if (!signerGroup || !person.inbox) return;
    const answer = async (accept: boolean, summary?: string) =>
      deliver(
        person.inbox!,
        {
          id: `${server.apId}#${accept ? "accepts" : "rejects"}/${crypto.randomUUID()}`,
          type: accept ? "Accept" : "Reject",
          actor: server.apId,
          object: { id: idOf(activity), type: "Join", actor, object: server.apId },
          to: [actor],
          ...(summary ? { summary } : {}),
        },
        signerGroup,
      );
    if (await isBannedFromChat(db, server.id, person.id)) return void (await answer(false, "banned"));
    const existing = await chatMember(db, server.id, person.id);
    if (!existing) {
      const code = str(h(activity, "inviteCode"));
      const allowed = server.public || (code !== null && (await useChatInvite(db, code, server.id)));
      if (!allowed) return void (await answer(false, server.public ? "closed" : "invite_required"));
      await addChatMember(db, server.id, person.id, "member", "active", idOf(activity));
      await emitChatEvent(db, { serverId: server.id, type: "membership" });
      await hostNotice(ctx, server, "member_join", person);
    }
    await answer(true);
    return;
  }

  if (type === "Leave") {
    if (idOf(activity.object) !== server.apId) return;
    const person = await accountByApId(db, actor);
    if (!person) return;
    const member = await chatMember(db, server.id, person.id);
    if (!member || member.role === "owner") return;
    await removeChatMember(db, server.id, person.id);
    await emitChatEvent(db, { serverId: server.id, type: "membership" });
    await hostNotice(ctx, server, "member_leave", person);
    return;
  }

  // The rest are messages and reactions, from members.
  const person = type === "Delete" ? null : await accountByApId(db, actor);
  if (type !== "Delete") {
    if (!person) return;
    const member = await chatMember(db, server.id, person.id);
    if (member?.state !== "active") return;
  }

  if ((type === "Create" || type === "Update") && isObject(activity.object) && typeOf(activity.object) === "ChatThread") {
    const object = activity.object;
    if (type !== "Create" || idOf(object.attributedTo) !== actor || hostOf(idOf(object)) !== signerHost) return;
    const stored = await threadFrom(db, server, object, person!.id);
    if (!stored) return;
    await emitChatEvent(db, { serverId: server.id, type: "thread", channelId: stored.channelId, ...(stored.parentId ? { messageId: stored.parentId } : {}) });
    await relay(ctx, server, activity, signerHost, stored.channelId);
    return;
  }

  // A vote in a poll here: counted, and the new counts go to every member instance.
  if (type === "Create" && isObject(activity.object) && isVote(activity.object)) {
    const vote = activity.object;
    const poll = await chatMessageByApId(db, idOf(vote.inReplyTo)!);
    if (!poll?.poll || poll.serverId !== server.id || (poll.poll.endsAt !== null && poll.poll.endsAt * 1000 < Date.now())) return;
    const choice = poll.poll.options.findIndex((o) => o.title === str(vote.name));
    if (choice < 0) return;
    // Votes are final, as Harmony's: one answer each in a single-choice poll.
    if (!poll.poll.multiple) {
      const already = await db.prepare("SELECT 1 FROM chat_poll_votes WHERE message_id = ? AND account_id = ?").bind(poll.id, person!.id).first();
      if (already) return;
    }
    await db.prepare("INSERT OR IGNORE INTO chat_poll_votes (message_id, account_id, choice, ap_id) VALUES (?, ?, ?, ?)").bind(poll.id, person!.id, choice, idOf(vote)).run();
    await recountChatPoll(db, poll.id);
    await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: poll.channelId, messageId: poll.id });
    await sendPollCounts(ctx, server, poll.id);
    return;
  }

  // The author ending their poll.
  if (type === "Update" && isObject(activity.object) && typeOf(activity.object) === "Question" && activity.object.closed) {
    const message = await chatMessageByApId(db, idOf(activity.object) ?? "");
    if (!message?.poll || message.serverId !== server.id || message.accountId !== person!.id) return;
    await setChatPoll(db, message.id, { ...message.poll, endsAt: Math.floor(Date.now() / 1000) });
    await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: message.channelId, messageId: message.id });
    await sendPollCounts(ctx, server, message.id);
    return;
  }

  if (type === "Create" || type === "Update") {
    const note = isObject(activity.object) ? activity.object : null;
    if (!note || !isMessageObject(note) || idOf(note.attributedTo) !== actor || hostOf(idOf(note)) !== signerHost) return;
    if (!namesServer(str(h(note, "serverId")), server)) return;
    const channel = await channelFor(db, server, note);
    if (!channel) return;
    if (channel.private && !(await mayWriteIn(db, server, channel, person!.id))) return;
    // Only browsers here hold an encrypted channel's keys: other instances can't write in it.
    if (channel.encrypted) return;
    const read = await readNote(db, note, ctx.config.domains.map((d) => d.domain.toLowerCase()));
    if (read.encrypted) return;
    if (type === "Create") {
      const stored = await createChatMessage(db, {
        threadId: read.threadId,
        poll: read.poll ? { ...read.poll, options: read.poll.options.map((o) => ({ title: o.title, votes: 0 })), voters: 0 } : null,
        apId: idOf(note)!,
        serverId: server.id,
        channelId: channel.id,
        accountId: person!.id,
        source: read.source,
        contentHtml: read.html,
        replyTo: read.replyTo,
        attachments: read.attachments,
        createdAt: publishedOf(note),
        authorName: read.authorName,
        authorAvatar: read.authorAvatar,
      });
      if (!stored) return;
      if (read.mentions.length) await setChatMentions(db, stored.id, read.mentions);
      await emitChatEvent(db, { serverId: server.id, type: "message", channelId: channel.id, messageId: stored.id });
    } else {
      const existing = await chatMessageByApId(db, idOf(note)!);
      if (!existing || existing.accountId !== person!.id || existing.serverId !== server.id) return;
      await editChatMessage(db, existing.id, read.source, read.html, read.attachments);
      await setChatMentions(db, existing.id, read.mentions);
      await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: existing.channelId, messageId: existing.id });
    }
    await relay(ctx, server, activity, signerHost, channel.id);
    return;
  }

  if (type === "Delete") {
    const id = idOf(activity.object);
    const existing = id ? await chatMessageByApId(db, id) : null;
    if (!existing || existing.serverId !== server.id || existing.deleted) return;
    const author = await accountById(db, existing.accountId);
    if (!author?.apId || hostOf(author.apId) !== signerHost) return;
    await deleteChatMessage(db, existing.id);
    await emitChatEvent(db, { serverId: server.id, type: "message_deleted", channelId: existing.channelId, messageId: existing.id });
    await relay(ctx, server, activity, signerHost, existing.channelId);
    return;
  }

  if (type && REACTIONS.has(type)) {
    const target = idOf(activity.object);
    const message = target ? await chatMessageByApId(db, target) : null;
    if (!message || message.serverId !== server.id || message.deleted) return;
    if (!(await addChatReaction(db, message.id, person!.id, reactionEmoji(activity), idOf(activity)))) return;
    await emitChatEvent(db, { serverId: server.id, type: "reaction", channelId: message.channelId, messageId: message.id });
    await relay(ctx, server, activity, signerHost, message.channelId);
    return;
  }

  if (type === "Undo") {
    const undone = activity.object;
    const reactionId = idOf(undone);
    const reaction = reactionId ? await chatReactionByApId(db, reactionId) : null;
    if (!reaction || reaction.accountId !== person!.id) return;
    const message = await chatMessageById(db, reaction.messageId);
    if (!message || message.serverId !== server.id) return;
    await removeChatReaction(db, reaction.messageId, reaction.accountId, reaction.emoji);
    await emitChatEvent(db, { serverId: server.id, type: "reaction", channelId: message.channelId, messageId: message.id });
    await relay(ctx, server, activity, signerHost, message.channelId);
  }
}

/** A member from another instance joined or left a group here: its notice, sent to the member instances. */
async function hostNotice(ctx: RequestContext, server: ChatServer, type: "member_join" | "member_leave", person: Account): Promise<void> {
  const db = ctx.bindings.DB;
  const message = await postChatNotice(db, server, { type, subject: person.apId }, { subject: person.displayName || person.username });
  if (!message) return;
  ctx.activities.sendNow({ kind: "chat_message", messageId: message.id, action: "create" });
  await emitChatEvent(db, { serverId: server.id, type: "message", channelId: message.channelId, messageId: message.id });
}

/** A ChatThread received, kept: its channel must be this group's, its parent message (if any) in it. */
async function threadFrom(db: D1Database, server: ChatServer, object: Json, createdBy: number): Promise<ChatThread | null> {
  const id = idOf(object);
  if (!id) return null;
  const known = await chatThreadByApId(db, id);
  if (known) return known;
  const channel = await channelFor(db, server, object);
  if (!channel) return null;
  const parent = idOf(object.inReplyTo) ? await chatMessageByApId(db, idOf(object.inReplyTo)!) : null;
  if (parent && parent.channelId !== channel.id) return null;
  return createChatThread(db, {
    serverId: server.id,
    channelId: channel.id,
    parentId: parent?.id ?? null,
    name: (str(object.name) ?? "Thread").slice(0, 100),
    createdBy,
    apId: id,
    domain: server.domain,
    createdAt: publishedOf(object),
  });
}

/** Whether someone may write in a private channel of a group here: its admins, and the people added. */
async function mayWriteIn(db: D1Database, server: ChatServer, channel: ChatChannel, accountId: number): Promise<boolean> {
  if (!channel.private || !server.local) return true;
  const member = await chatMember(db, server.id, accountId);
  if (member?.role === "owner" || member?.role === "admin") return true;
  return (await chatChannelAccessIds(db, channel.id)).includes(accountId);
}

/** A poll here's new counts: an Update of its Question to the member instances. */
async function sendPollCounts(ctx: RequestContext, server: ChatServer, messageId: number): Promise<void> {
  const db = ctx.bindings.DB;
  const message = await chatMessageById(db, messageId);
  if (!message || !server.local) return;
  const channel = await chatChannelById(db, message.channelId);
  if (!channel || !message.poll) return;
  // The Group's Update of the Question, as Harmony sends a poll's counts (not relayed).
  const update = {
    id: `${server.apId}/polls/${message.apId.split("/").at(-1)}/${Date.now()}`,
    type: "Update",
    actor: server.apId,
    object: {
      id: message.apId,
      type: "Question",
      name: message.source.slice(0, 300),
      ...pollFields(message.poll),
      context: channel.apId,
      "harmony:serverId": server.uuid,
    },
    to: [`${server.apId}/members`],
  };
  await relay(ctx, server, update, null, channel.id, true);
}

const publishedOf = (note: Json) => {
  const at = Date.parse(str(note.published) ?? "");
  const nowS = Math.floor(Date.now() / 1000);
  // A clock a little ahead is fine; a message from the future isn't.
  return Number.isFinite(at) ? Math.min(Math.floor(at / 1000), nowS) : nowS;
};

/** The channel a Note names (its context), if it's one of this server's. */
async function channelFor(db: D1Database, server: ChatServer, note: Json): Promise<ChatChannel | null> {
  const context = idOf(note.context) ?? str(h(note, "channelId"));
  if (!context) return null;
  let channel = await chatChannelByApId(db, context);
  // A member instance writes the channel URL with its own domain: match by the UUID in its path, as Harmony does.
  if (!channel || channel.serverId !== server.id) {
    const uuid = /\/channels\/([0-9A-Za-z-]{8,64})\/?$/.exec(context)?.[1] ?? (/^[0-9A-Za-z-]{8,64}$/.test(context) ? context : null);
    channel = uuid ? ((await chatChannelsOf(db, server.id)).find((c) => c.uuid === uuid) ?? null) : null;
  }
  return channel && channel.serverId === server.id && !channel.removed && channel.kind === "text" ? channel : null;
}

/** Passes a member's activity on to the other member instances, as an Announce from the Group. */
async function relay(ctx: RequestContext, server: ChatServer, inner: Json, exceptHost: string | null, channelId?: number, asGroup = false): Promise<void> {
  const db = ctx.bindings.DB;
  let hosts = (await chatMemberHosts(db, server.id)).filter((host) => host !== exceptHost);
  // A private channel goes only to instances whose members here may all see it, as Harmony does.
  const channel = channelId !== undefined ? await chatChannelById(db, channelId) : null;
  if (channel?.private) {
    const allowed = new Set(await chatChannelAccessIds(db, channel.id));
    const members = await chatMembers(db, server.id, 1000);
    for (const m of members) if (m.role !== "member") allowed.add(m.accountId);
    hosts = hosts.filter((host) => members.filter((m) => m.apId && hostOf(m.apId) === host).every((m) => allowed.has(m.accountId)));
  }
  if (!hosts.length) return;
  const signer = await groupSigner(db, server);
  if (!signer) return;
  // The Group's own activities (its bots' and webhooks' messages, poll counts) go as they are.
  if (asGroup) {
    const own = { "@context": CONTEXT, ...inner };
    await Promise.all(hosts.map((host) => deliver(copyInbox(host, server), own, signer)));
    return;
  }
  const { "@context": _context, ...activity } = inner;
  const innerId = idOf(inner) ?? crypto.randomUUID();
  const announce = {
    id: `${server.apId}/relays/${encodeURIComponent(innerId.replace(/^https?:\/\//, "")).slice(0, 200)}`,
    type: "Announce",
    actor: server.apId,
    object: activity,
    to: [`${server.apId}/members`],
    cc: [`${server.apId}/members`],
  };
  await Promise.all(hosts.map((host) => deliver(copyInbox(host, server), announce, signer)));
}

/** Handles a delivery from the Group of a server hosted elsewhere, to its copy here. */
async function asMember(ctx: RequestContext, server: ChatServer, activity: Json): Promise<void> {
  const db = ctx.bindings.DB;
  const type = typeOf(activity);

  if (type === "Accept" || type === "Reject") {
    const joinId = idOf(activity.object);
    const member = joinId ? await chatMemberByJoin(db, joinId) : null;
    if (!member || member.serverId !== server.id) return;
    if (type === "Accept") {
      await setChatMemberState(db, server.id, member.accountId, "active");
      await refreshCopy(ctx, server.apId, member.accountId);
    } else {
      await removeChatMember(db, server.id, member.accountId);
    }
    await emitChatEvent(db, { serverId: server.id, type: "membership", accounts: [member.accountId] });
    return;
  }

  if (type === "Announce") {
    const inner = isObject(activity.object) ? activity.object : null;
    if (inner) await relayed(ctx, server, inner);
    return;
  }

  // The Group's own messages (bots', webhooks', bridged people's), Created, Updated or Deleted by it.
  const own = isObject(activity.object) ? activity.object : null;
  if ((type === "Create" || type === "Update") && own && typeOf(own) === "Note" && idOf(own.attributedTo) === server.apId) {
    return groupMessage(ctx, server, own, type);
  }
  if (type === "Delete" && idOf(activity.object) !== server.apId) return relayed(ctx, server, activity);

  // A poll's counts, from the Group that holds it.
  if (type === "Update" && own && typeOf(own) === "Question") {
    const message = await chatMessageByApId(db, idOf(own) ?? "");
    const poll = readPoll(own);
    if (!message?.poll || message.serverId !== server.id || !poll) return;
    await setChatPoll(db, message.id, { ...poll, endsAt: poll.endsAt ?? message.poll.endsAt });
    await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: message.channelId, messageId: message.id });
    return;
  }

  // A member's roles, all of them.
  if (type === "Update" && own && typeOf(own) === "MemberRoles") {
    const memberApId = idOf(own.member);
    const person = memberApId ? await accountByApId(db, memberApId) ?? (await accountForLocalApId(ctx, memberApId)) : null;
    if (!person) return;
    const roles = new Map((await chatRoles(db, server.id)).map((r) => [r.apId, r.id]));
    const ids = listOf(own.roles).map(idOf).map((id) => (id ? roles.get(id) : undefined)).filter((id): id is number => id !== undefined);
    await setChatMemberRoles(db, server.id, person.id, ids);
    await emitChatEvent(db, { serverId: server.id, type: "membership" });
    return;
  }

  // A Create straight from the Group (not wrapped): handled as a relay.
  if (type === "Create" && isObject(activity.object)) return relayed(ctx, server, activity);

  // A message pinned to (or taken from) a channel's pins.
  if ((type === "Add" || type === "Remove") && /\/pins$/.test(idOf(activity.target) ?? "")) {
    const id = idOf(activity.object);
    const message = id ? await chatMessageByApId(db, id) : null;
    if (!message || message.serverId !== server.id) return;
    await setChatPinned(db, message.id, type === "Add");
    await emitChatEvent(db, { serverId: server.id, type: "pins", channelId: message.channelId, messageId: message.id });
    return;
  }

  if (type === "Remove") {
    const object = idOf(activity.object);
    const target = idOf(activity.target) ?? "";
    if (object && target.endsWith("/members")) {
      const person = object ? await accountForLocalApId(ctx, object) : null;
      if (person) {
        await emitChatEvent(db, { serverId: server.id, type: "membership", accounts: [person.id] });
        await removeChatMember(db, server.id, person.id);
      }
      return;
    }
    return refreshAny(ctx, server);
  }

  if (type === "Delete" && idOf(activity.object) === server.apId) {
    await emitChatEvent(db, { serverId: server.id, type: "server_deleted" });
    await deleteChatServer(db, server.id);
    return;
  }

  if (type === "Update" && isObject(activity.object) && idOf(activity.object) === server.apId) {
    const parsed = parseGroup(activity.object);
    if (parsed?.channels.length) {
      await upsertRemoteChatServer(db, parsed);
      await emitChatEvent(db, { serverId: server.id, type: "server" });
    } else await refreshAny(ctx, server);
    return;
  }

  // Channel and role changes: read the Group again.
  if (type === "Add" || type === "Update") await refreshAny(ctx, server);
}

/** A message the Group itself sends: a bot's, a webhook's or a bridged person's, under the name it gives. */
async function groupMessage(ctx: RequestContext, server: ChatServer, note: Json, type: "Create" | "Update"): Promise<void> {
  const db = ctx.bindings.DB;
  if (!namesServer(str(h(note, "serverId")), server) || hostOf(idOf(note)) !== hostOf(server.apId)) return;
  const channel = await channelFor(db, server, note);
  if (!channel) return;
  const read = await readNote(db, note, ctx.config.domains.map((d) => d.domain.toLowerCase()));
  // A thread palm doesn't hold: dropped, as Harmony drops it.
  if (str(h(note, "threadId")) && read.threadId === null) return;
  const existing = await chatMessageByApId(db, idOf(note)!);
  if (type === "Update") {
    if (!existing || existing.serverId !== server.id) return;
    await editChatMessage(db, existing.id, read.source, read.html, read.attachments);
    await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: existing.channelId, messageId: existing.id });
    return;
  }
  if (existing) return;
  // A notice (someone joined, left, was removed): kept as one, with the actors it names.
  const system = readSystem(note);
  const stored = await createChatMessage(db, {
    apId: idOf(note)!,
    serverId: server.id,
    channelId: channel.id,
    // No account of its own: shown under the name and picture it gives.
    accountId: 0,
    system,
    source: read.source,
    contentHtml: read.html,
    replyTo: read.replyTo,
    attachments: read.attachments,
    createdAt: publishedOf(note),
    authorName: system ? null : (read.authorName ?? server.name),
    authorAvatar: read.authorAvatar,
    threadId: read.threadId,
    poll: read.poll,
    encrypted: read.encrypted,
  });
  if (stored && read.mentions.length) await setChatMentions(db, stored.id, read.mentions);
  if (stored) await emitChatEvent(db, { serverId: server.id, type: "message", channelId: channel.id, messageId: stored.id });
}

/** One of the host's relays: a member's message, edit, deletion or reaction. */
async function relayed(ctx: RequestContext, server: ChatServer, inner: Json): Promise<void> {
  const db = ctx.bindings.DB;
  const type = typeOf(inner);
  const actor = idOf(inner.actor);
  if (!actor) return;

  if (type === "Create" && isObject(inner.object) && typeOf(inner.object) === "ChatThread") {
    const object = inner.object;
    if (idOf(object.attributedTo) !== actor) return;
    const creator = await personFor(ctx, actor);
    if (!creator) return;
    const stored = await threadFrom(db, server, object, creator.id);
    if (stored) await emitChatEvent(db, { serverId: server.id, type: "thread", channelId: stored.channelId, ...(stored.parentId ? { messageId: stored.parentId } : {}) });
    return;
  }

  if (type === "Create" || type === "Update") {
    const note = isObject(inner.object) ? inner.object : null;
    if (!note || !isMessageObject(note) || idOf(note.attributedTo) !== actor || hostOf(idOf(note)) !== hostOf(actor)) return;
    if (!namesServer(str(h(note, "serverId")), server)) return;
    let channel = await channelFor(db, server, note);
    if (!channel) {
      await refreshAny(ctx, server);
      channel = await channelFor(db, server, note);
      if (!channel) return;
    }
    if (type === "Update") {
      const existing = await chatMessageByApId(db, idOf(note)!);
      if (!existing || existing.serverId !== server.id) return;
      const author = await accountById(db, existing.accountId);
      if ((author?.apId ?? (author ? urls.user(author.domain, author.username) : null)) !== actor) return;
      const read = await readNote(db, note, ctx.config.domains.map((d) => d.domain.toLowerCase()));
      await editChatMessage(db, existing.id, read.source, read.html, read.attachments);
      await setChatMentions(db, existing.id, read.mentions);
      // A poll's counts, as its host has them.
      if (read.poll && existing.poll) await setChatPoll(db, existing.id, read.poll);
      await emitChatEvent(db, { serverId: server.id, type: "message_updated", channelId: existing.channelId, messageId: existing.id });
      return;
    }
    // Our own message, back from a host that echoes: already here.
    if (await chatMessageByApId(db, idOf(note)!)) return;
    const author = await personFor(ctx, actor);
    if (!author || author.banned) return;
    const read = await readNote(db, note, ctx.config.domains.map((d) => d.domain.toLowerCase()));
    const stored = await createChatMessage(db, {
      threadId: read.threadId,
      poll: read.poll,
      encrypted: read.encrypted,
      apId: idOf(note)!,
      serverId: server.id,
      channelId: channel.id,
      accountId: author.id,
      source: read.source,
      contentHtml: read.html,
      replyTo: read.replyTo,
      attachments: read.attachments,
      createdAt: publishedOf(note),
      authorName: read.authorName,
      authorAvatar: read.authorAvatar,
    });
    if (stored && read.mentions.length) await setChatMentions(db, stored.id, read.mentions);
    if (stored) await emitChatEvent(db, { serverId: server.id, type: "message", channelId: channel.id, messageId: stored.id });
    return;
  }

  if (type === "Delete") {
    const id = idOf(inner.object);
    const existing = id ? await chatMessageByApId(db, id) : null;
    if (!existing || existing.serverId !== server.id || existing.deleted) return;
    await deleteChatMessage(db, existing.id);
    await emitChatEvent(db, { serverId: server.id, type: "message_deleted", channelId: existing.channelId, messageId: existing.id });
    return;
  }

  if (type && REACTIONS.has(type)) {
    const target = idOf(inner.object);
    const message = target ? await chatMessageByApId(db, target) : null;
    if (!message || message.serverId !== server.id || message.deleted) return;
    const person = await personFor(ctx, actor);
    if (!person) return;
    if (await addChatReaction(db, message.id, person.id, reactionEmoji(inner), idOf(inner))) {
      await emitChatEvent(db, { serverId: server.id, type: "reaction", channelId: message.channelId, messageId: message.id });
    }
    return;
  }

  if (type === "Undo") {
    const reactionId = idOf(inner.object);
    const reaction = reactionId ? await chatReactionByApId(db, reactionId) : null;
    if (!reaction) return;
    const message = await chatMessageById(db, reaction.messageId);
    if (!message || message.serverId !== server.id) return;
    await removeChatReaction(db, reaction.messageId, reaction.accountId, reaction.emoji);
    await emitChatEvent(db, { serverId: server.id, type: "reaction", channelId: message.channelId, messageId: message.id });
  }
}

/** A local person by their actor ID. */
async function accountForLocalApId(ctx: RequestContext, apId: string): Promise<Account | null> {
  if (!ctx.config.domains.some((d) => d.domain.toLowerCase() === hostOf(apId))) return null;
  return personFor(ctx, apId);
}

/** Reads a copy's Group again, signed as any member here. */
async function refreshAny(ctx: RequestContext, server: ChatServer): Promise<void> {
  const member = (await localChatMemberIds(ctx.bindings.DB, server.id))[0];
  await refreshCopy(ctx, server.apId, member ?? null);
  await emitChatEvent(ctx.bindings.DB, { serverId: server.id, type: "server" });
}

// --- reading other instances' servers ------------------------------------------

/** A Group document as a server to keep a copy of, if it's a chat server. */
export function parseGroup(doc: Json): import("@palm/db").RemoteServer | null {
  const apId = idOf(doc);
  if (!apId || !typesOf(doc).includes("Group")) return null;
  const kind = str(h(doc, "type"));
  if (kind !== "ChatServer" && kind !== "harmony:ChatServer") return null;
  const host = hostOf(apId);
  const inbox = str(doc.inbox);
  if (!host || !inbox || hostOf(inbox) !== host) return null;
  const uuid = new URL(apId).pathname.split("/").filter(Boolean).at(-1) ?? apId;
  const raw = listOf(h(doc, "channels")).filter(isObject);
  const byUuid = new Map<string, string>();
  for (const c of raw) {
    const id = idOf(c);
    const local = str(c.localId) ?? (id ? id.split("/").at(-1)! : null);
    if (id && local) byUuid.set(local, id);
  }
  const channels: RemoteChannel[] = [];
  raw.forEach((c, i) => {
    const id = idOf(c);
    if (!id || hostOf(id) !== host) return;
    const t = typeOf(c) ?? "";
    const declared = str(c.channelType);
    const kind: ChannelKind = t === "Category" || declared === "category" ? "category" : t === "VoiceChannel" || declared === "voice" ? "voice" : "text";
    const category = str(c.category);
    const categoryApId = category && /^https:\/\//.test(category) ? category : (byUuid.get(str(c.categoryId) ?? category ?? "") ?? null);
    channels.push({
      apId: id,
      uuid: str(c.localId) ?? id.split("/").at(-1)!,
      kind,
      name: (str(c.name) ?? "channel").slice(0, 100),
      topic: str(c.description) ?? str(c.summary),
      category: categoryApId,
      position: typeof c.position === "number" ? c.position : typeof c.order === "number" ? c.order : i,
      private: h(c, "private") === true || c.isPrivate === true,
      // End-to-end encrypted on the host: shown with a lock, unreadable and closed to writing here.
      encrypted: isObject(h(c, "encryption")) && (h(c, "encryption") as Json).messages === true,
      voiceEncrypted: isObject(h(c, "encryption")) && (h(c, "encryption") as Json).voice === true,
    });
  });
  // Roles, for show; without the property (Harmony before 1.9.1) the copy's stay as they are.
  const rolesValue = h(doc, "roles");
  const roles = Array.isArray(rolesValue)
    ? rolesValue
        .filter(isObject)
        .map((r, i) => ({
          apId: idOf(r) ?? "",
          name: (str(r.name) ?? "role").slice(0, 100),
          color: /^#[0-9a-fA-F]{6}$/.test(str(r.color) ?? "") ? str(r.color) : null,
          position: typeof r.position === "number" ? r.position : rolesValue.length - i,
          hoist: r.hoist === true,
          mentionable: r.mentionable === true,
          emoji: str(r.unicodeEmoji)?.slice(0, 16) ?? null,
        }))
        .filter((r) => hostOf(r.apId) === host)
    : undefined;
  const icon = isObject(doc.icon) ? (idOf(doc.icon.url) ?? str(doc.icon.url)) : str(doc.icon);
  const members = idOf(doc.members);
  const count = h(doc, "memberCount");
  const emojis = listOf(h(doc, "emojis"))
    .filter(isObject)
    .map((e) => {
      const shortcode = (str(e.name) ?? str(e.shortcode) ?? "").replace(/^:|:$/g, "");
      const url = isObject(e.icon) ? str(e.icon.url) : str(e.url);
      return { shortcode, url: url ?? "", apId: idOf(e) };
    })
    .filter((e) => /^[A-Za-z0-9_]{2,32}$/.test(e.shortcode) && /^https:\/\//.test(e.url))
    .slice(0, 200);
  // harmony:public decides; without it (Harmony before 1.9.3), discoverable: false means private.
  const publicValue = h(doc, "public");
  return {
    emojis,
    ...(roles ? { roles } : {}),
    apId,
    uuid,
    domain: host,
    slug: (str(doc.preferredUsername) ?? uuid).slice(0, 100),
    name: (str(doc.name) ?? str(doc.preferredUsername) ?? "Chat server").slice(0, 200),
    description: str(doc.summary) ? htmlToText(str(doc.summary)!).slice(0, 2000) : null,
    iconUrl: icon && /^https:\/\//.test(icon) ? icon : null,
    public: typeof publicValue === "boolean" ? publicValue : doc.discoverable !== false,
    inbox,
    membersUrl: members,
    memberCount: typeof count === "number" ? count : 0,
    channels,
  };
}

/** Fetches a Group and keeps (or updates) its copy. Signed as `asAccountId` when given. */
async function refreshCopy(ctx: RequestContext, apId: string, asAccountId: number | null): Promise<ChatServer | null> {
  const db = ctx.bindings.DB;
  const account = asAccountId !== null ? await accountById(db, asAccountId) : null;
  const signer = account && !account.apId ? await personSigner(db, account) : null;
  const doc = await signedGet(apId, signer);
  const parsed = doc ? parseGroup(doc) : null;
  if (!parsed || parsed.apId !== apId) return null;
  return upsertRemoteChatServer(db, parsed);
}

/**
 * Finds a chat server by handle (`name@host`), URL, or invite link, keeping
 * a copy of one hosted elsewhere. Servers here are found directly.
 */
export async function resolveChatServer(ctx: RequestContext, query: string, asAccountId: number): Promise<{ serverId: number; invite: string | null } | null> {
  const db = ctx.bindings.DB;
  const q = query.trim();
  const local = (host: string | null) => !!host && ctx.config.domains.some((d) => d.domain.toLowerCase() === host);
  let url: URL | null = null;
  try {
    url = new URL(q.startsWith("http") ? q : `https://${q}`);
  } catch {
    url = null;
  }
  const handle = /^[!@]?([A-Za-z0-9_.-]+)@([a-z0-9.-]+\.[a-z]{2,}(?::\d+)?)$/i.exec(q);
  if (handle) {
    const [, name, host] = handle;
    if (local(host!.toLowerCase())) {
      const found = await localChatServerBySlug(db, host!.toLowerCase(), name!);
      return found ? { serverId: found.id, invite: null } : null;
    }
    const finger = await fetch(`https://${host}/.well-known/webfinger?resource=${encodeURIComponent(`acct:${name}@${host}`)}`, {
      headers: { accept: "application/jrd+json, application/json" },
      signal: AbortSignal.timeout(6000),
    }).catch(() => null);
    const jrd = finger?.ok ? ((await finger.json().catch(() => null)) as Json | null) : null;
    const self = listOf(jrd?.links).find((l) => isObject(l) && l.rel === "self" && /activity\+json|ld\+json/.test(str(l.type) ?? "")) as Json | undefined;
    const href = str(self?.href);
    if (!href) return null;
    const server = await refreshCopy(ctx, href, asAccountId);
    return server ? { serverId: server.id, invite: null } : null;
  }
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  const host = url.host.toLowerCase();
  const serverPath = /^\/servers\/([0-9A-Za-z-]{8,64})\/?$/.exec(url.pathname);
  if (serverPath) {
    if (local(host)) {
      const found = await chatServerByUuid(db, serverPath[1]!, host);
      return found?.local ? { serverId: found.id, invite: null } : null;
    }
    const known = await chatServerByApId(db, `https://${host}/servers/${serverPath[1]}`);
    const server = (await refreshCopy(ctx, `https://${host}/servers/${serverPath[1]}`, asAccountId)) ?? known;
    return server ? { serverId: server.id, invite: null } : null;
  }
  // An invite link: its code is the last part of the path (palm's /chat/invite/{code}, Harmony's own).
  const code = url.pathname.split("/").filter(Boolean).at(-1) ?? url.searchParams.get("code") ?? "";
  if (!/^[0-9A-Za-z_-]{4,64}$/.test(code)) return null;
  if (local(host)) {
    const invite = await chatInvite(db, code);
    return invite && inviteUsable(invite) ? { serverId: invite.serverId, invite: code } : null;
  }
  const res = await fetch(`https://${host}/api/federation/invites/${encodeURIComponent(code)}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  // Harmony says why it refuses: a group closed to other servers, or a spent invite.
  if (res && !res.ok && (res.status === 403 || res.status === 410)) {
    const why = (await res.json().catch(() => null)) as Json | null;
    const said = str(why?.error);
    throw new Error(`chat_join_refused: ${said ?? (res.status === 410 ? "That invite has expired or been used up" : `${host} refused the invite`)}`);
  }
  const preview = res?.ok ? await res.text().catch(() => "") : "";
  const found = new RegExp(`https://${host.replace(/[.]/g, "\\.")}/servers/[0-9A-Za-z-]{8,64}`).exec(preview)?.[0];
  let apId = found ?? null;
  if (!apId) {
    try {
      const doc = JSON.parse(preview) as Json;
      const server = isObject(doc.server) ? doc.server : doc;
      const uuid = str(server.uuid) ?? str(server.id);
      if (uuid && /^[0-9A-Za-z-]{8,64}$/.test(uuid)) apId = `https://${host}/servers/${uuid}`;
    } catch {
      apId = null;
    }
  }
  if (!apId) return null;
  const server = await refreshCopy(ctx, apId, asAccountId);
  return server ? { serverId: server.id, invite: code } : null;
}

// --- sending --------------------------------------------------------------------

const chatTasks = new Set<FederationTask["kind"]>(["chat_member_roles", "chat_message", "chat_thread", "chat_poll_voted", "chat_pinned", "chat_reaction", "chat_join", "chat_leave", "chat_server_updated", "chat_member_removed", "chat_server_deleted"]);
export const isChatTask = (task: FederationTask): task is Extract<FederationTask, { kind: `chat_${string}` }> => chatTasks.has(task.kind);

export async function runChatTask(ctx: RequestContext, task: Extract<FederationTask, { kind: `chat_${string}` }>): Promise<void> {
  const before = transientFailures;
  await runChatTaskOnce(ctx, task);
  // A delivery that may work later: the task runs again (on the queue, with its
  // backoff). Instances that already have it ignore the repeat.
  if (transientFailures > before) throw new Error(`chat_delivery_retry: ${task.kind}`);
}

async function runChatTaskOnce(ctx: RequestContext, task: Extract<FederationTask, { kind: `chat_${string}` }>): Promise<void> {
  const db = ctx.bindings.DB;
  switch (task.kind) {
    case "chat_message": {
      const message = await chatMessageById(db, task.messageId);
      if (!message) return;
      const [server, channel, author] = await Promise.all([chatServerById(db, message.serverId), chatChannelById(db, message.channelId), accountById(db, message.accountId)]);
      if (!server || !channel || (!author && !message.system)) return;
      // A webhook's message or a notice is the Group's: it sends the Create, Update and Delete itself.
      if (server.local && (message.webhookId !== null || message.system)) {
        // Notices Harmony only shows on the host (thread started, encryption changed) stay here.
        if (message.system && !LIVE_SYSTEM_TYPES.has(message.system.type)) return;
        const activity: Json =
          task.action === "delete"
            ? { id: `${message.apId}#delete`, type: "Delete", actor: server.apId, object: message.apId, to: [`${server.apId}/members`] }
            : {
                id: task.action === "create" ? `${message.apId}#create` : `${message.apId}#update/${message.editedAt ?? Date.now()}`,
                type: task.action === "create" ? "Create" : "Update",
                actor: server.apId,
                object: await noteObject(db, message, author, server, channel),
                to: [`${server.apId}/members`],
              };
        return relay(ctx, server, activity, null, channel.id, true);
      }
      if (!author) return;
      if (author.apId) {
        // An admin here removing someone else's message: the Group says so.
        if (task.action !== "delete" || !server.local) return;
        const del = { id: `${server.apId}#deletes/${crypto.randomUUID()}`, type: "Delete", actor: server.apId, object: { id: message.apId, type: "Tombstone", formerType: "Note" }, to: [`${server.apId}/members`] };
        return relay(ctx, server, del, null, channel.id);
      }
      const actor = urls.user(author.domain, author.username);
      const activity: Json =
        task.action === "delete"
          ? {
              id: `${message.apId}#delete`,
              type: "Delete",
              actor,
              object: { id: message.apId, type: "Tombstone", formerType: "Note" },
              to: [`${server.apId}/members`],
            }
          : {
              id: task.action === "create" ? `${message.apId}#create` : `${message.apId}#update/${message.editedAt ?? Date.now()}`,
              type: task.action === "create" ? "Create" : "Update",
              actor,
              object: await noteObject(db, message, author, server, channel),
              to: [`${server.apId}/members`],
            };
      return sendFromMember(ctx, server, author, activity, channel.id);
    }
    case "chat_thread": {
      const thread = await chatThreadById(db, task.threadId);
      const server = thread ? await chatServerById(db, thread.serverId) : null;
      const creator = thread ? await accountById(db, thread.createdBy) : null;
      if (!thread || !server || !creator || creator.apId) return;
      const object = await threadObject(db, thread, server);
      if (!object) return;
      const activity = { id: `${thread.apId}#create`, type: "Create", actor: object.attributedTo, object, to: object.to };
      return sendFromMember(ctx, server, creator, activity, thread.channelId);
    }
    case "chat_poll_voted": {
      const message = await chatMessageById(db, task.messageId);
      const server = message ? await chatServerById(db, message.serverId) : null;
      const voter = await accountById(db, task.accountId);
      if (!message?.poll || !server || !voter || voter.apId) return;
      // A poll here: everyone gets the new counts. One elsewhere: each choice goes to its group, as a vote.
      if (server.local) return sendPollCounts(ctx, server, message.id);
      if (!server.inbox) return;
      const signer = await personSigner(db, voter);
      if (!signer) return;
      const { results } = await db
        .prepare("SELECT choice, ap_id FROM chat_poll_votes WHERE message_id = ? AND account_id = ?")
        .bind(message.id, voter.id)
        .all<{ choice: number; ap_id: string | null }>();
      const actor = urls.user(voter.domain, voter.username);
      for (const v of results) {
        const title = message.poll.options[v.choice]?.title;
        if (!title || !v.ap_id) continue;
        const note = { id: v.ap_id, type: "Note", attributedTo: actor, name: title, inReplyTo: message.apId, to: [server.apId] };
        await deliver(server.inbox, { id: `${v.ap_id}#create`, type: "Create", actor, object: note, to: [server.apId] }, signer);
      }
      return;
    }
    case "chat_pinned": {
      const message = await chatMessageById(db, task.messageId);
      const server = message ? await chatServerById(db, message.serverId) : null;
      const channel = message ? await chatChannelById(db, message.channelId) : null;
      if (!message || !server?.local || !channel) return;
      const signer = await groupSigner(db, server);
      if (!signer) return;
      const activity = {
        id: `${server.apId}#pins/${crypto.randomUUID()}`,
        type: task.pinned ? "Add" : "Remove",
        actor: server.apId,
        object: message.apId,
        target: `${channel.apId}/pins`,
        to: [`${server.apId}/members`],
      };
      await Promise.all((await chatMemberHosts(db, server.id)).map((host) => deliver(copyInbox(host, server), activity, signer)));
      return;
    }
    case "chat_reaction": {
      const message = await chatMessageById(db, task.messageId);
      const author = await accountById(db, task.accountId);
      const server = message ? await chatServerById(db, message.serverId) : null;
      if (!message || !author || author.apId || !server) return;
      const actor = urls.user(author.domain, author.username);
      const like = { id: task.apId, type: "Like", actor, object: message.apId, content: task.emoji, _misskey_reaction: task.emoji, to: [`${server.apId}/members`] };
      const activity = task.undo ? { id: `${task.apId}#undo`, type: "Undo", actor, object: like, to: like.to } : like;
      return sendFromMember(ctx, server, author, activity, message.channelId);
    }
    case "chat_join":
    case "chat_leave": {
      const server = await chatServerById(db, task.serverId);
      const author = await accountById(db, task.accountId);
      if (!server || server.local || !server.inbox || !author || author.apId) return;
      const signer = await personSigner(db, author);
      if (!signer) return;
      const actor = urls.user(author.domain, author.username);
      if (task.kind === "chat_join") {
        const member = await chatMember(db, server.id, author.id);
        if (!member?.joinApId) return;
        await deliver(
          server.inbox,
          { id: member.joinApId, type: "Join", actor, object: server.apId, to: [server.apId], ...(task.invite ? { "harmony:inviteCode": task.invite } : {}) },
          signer,
        );
      } else {
        await deliver(server.inbox, { id: `${actor}#chat-leave/${crypto.randomUUID()}`, type: "Leave", actor, object: server.apId, to: [server.apId] }, signer);
      }
      return;
    }
    case "chat_server_updated": {
      const server = await chatServerById(db, task.serverId);
      if (!server?.local) return;
      const signer = await groupSigner(db, server);
      if (!signer) return;
      const { "@context": _c, ...group } = await groupObject(ctx, server, true);
      const update = { id: `${server.apId}#updates/${server.updatedAt}-${crypto.randomUUID()}`, type: "Update", actor: server.apId, object: group, to: [`${server.apId}/members`] };
      const hosts = await chatMemberHosts(db, server.id);
      await Promise.all(hosts.map((host) => deliver(copyInbox(host, server), update, signer)));
      // A channel's own Update too, which Harmony reads for its flags (encryption, private).
      const channel = task.channelId !== undefined ? await chatChannelById(db, task.channelId) : null;
      if (channel && channel.serverId === server.id) {
        const channels = await chatChannelsOf(db, server.id);
        const object = channelObject(channel, channels);
        const change = { "@context": CONTEXT, id: `${channel.apId}#updates/${crypto.randomUUID()}`, type: channel.removed ? "Remove" : "Update", actor: server.apId, object, target: server.apId, to: [`${server.apId}/members`] };
        await Promise.all(hosts.map((host) => deliver(copyInbox(host, server), change, signer)));
      }
      return;
    }
    case "chat_member_roles": {
      const server = await chatServerById(db, task.serverId);
      const person = await accountById(db, task.accountId);
      if (!server?.local || !person) return;
      const roles = await chatRoles(db, server.id);
      const held = new Set((await chatMemberRoleIds(db, server.id, [person.id])).get(person.id) ?? []);
      const update = {
        "@context": CONTEXT,
        id: `${server.apId}#member-roles/${crypto.randomUUID()}`,
        type: "Update",
        actor: server.apId,
        object: { type: "harmony:MemberRoles", member: person.apId ?? urls.user(person.domain, person.username), roles: roles.filter((r) => held.has(r.id)).map((r) => r.apId) },
        to: [`${server.apId}/members`],
      };
      const signer = await groupSigner(db, server);
      if (!signer) return;
      await Promise.all((await chatMemberHosts(db, server.id)).map((host) => deliver(copyInbox(host, server), update, signer)));
      return;
    }
    case "chat_member_removed": {
      const server = await chatServerById(db, task.serverId);
      const person = await accountById(db, task.accountId);
      if (!server?.local || !person?.apId) return;
      const signer = await groupSigner(db, server);
      if (!signer) return;
      const remove = {
        id: `${server.apId}#removes/${crypto.randomUUID()}`,
        type: "Remove",
        actor: server.apId,
        object: person.apId,
        target: `${server.apId}/members`,
        "harmony:reason": task.reason,
        published: new Date().toISOString(),
        to: [person.apId],
      };
      const host = hostOf(person.apId)!;
      if (person.inbox) await deliver(person.inbox, remove, signer);
      await deliver(copyInbox(host, server), remove, signer);
      return;
    }
    case "chat_server_deleted": {
      const owner = await accountById(db, task.ownerId);
      if (!owner) return;
      const rsa = await rsaOf(db, owner.id);
      if (!rsa) return;
      const signer = { keyId: `${task.apId}#main-key`, privateKey: await importJwkCached(rsa.privateJwk, "private") };
      const uuid = task.apId.split("/").at(-1)!;
      const del = { id: `${task.apId}#delete`, type: "Delete", actor: task.apId, object: task.apId, to: task.memberIds };
      await Promise.all(task.hosts.map((host) => deliver(`https://${host}/servers/${uuid}/inbox`, del, signer)));
      return;
    }
  }
}

/**
 * Sends a member's activity: to the Group when the server is elsewhere, or,
 * for a server hosted here, relayed straight to the member instances.
 */
async function sendFromMember(ctx: RequestContext, server: ChatServer, author: Account, activity: Json, channelId?: number): Promise<void> {
  if (server.local) return relay(ctx, server, activity, null, channelId);
  if (!server.inbox) return;
  const signer = await personSigner(ctx.bindings.DB, author);
  if (signer) await deliver(server.inbox, activity, signer);
}
