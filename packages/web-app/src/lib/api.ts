/**
 * palm's own client APIs, as any app uses them: Mastodon's for people,
 * statuses, timelines and notifications; Lemmy's for communities, their posts,
 * comments and votes; PeerTube's for videos. One OAuth token works for all three.
 */
import { auth } from "./auth.svelte.ts";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

async function call<T>(method: string, path: string, opts: { query?: Query; json?: unknown; form?: FormData } = {}): Promise<T> {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const headers: Record<string, string> = {};
  const token = auth.current?.token;
  if (token) headers.authorization = `Bearer ${token}`;
  let body: BodyInit | null = null;
  if (opts.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) body = opts.form;
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;
  if (!res.ok) {
    const err = data as { error?: string; message?: string; detail?: string } | null;
    throw new ApiError(res.status, err?.error ?? err?.detail ?? err?.message ?? `palm answered ${res.status}`);
  }
  return data as T;
}

const get = <T>(path: string, query?: Query) => call<T>("GET", path, query ? { query } : {});
const post = <T>(path: string, json?: unknown) => call<T>("POST", path, json === undefined ? {} : { json });
const put = <T>(path: string, json?: unknown) => call<T>("PUT", path, json === undefined ? {} : { json });

// --- Mastodon ------------------------------------------------------------------

export interface MAccount {
  roles?: { id: string; name: string; color: string }[];
  id: string;
  username: string;
  acct: string;
  display_name: string;
  note: string;
  avatar: string;
  header: string;
  url: string;
  locked: boolean;
  bot: boolean;
  followers_count: number;
  following_count: number;
  statuses_count: number;
  fields: { name: string; value: string; verified_at: string | null }[];
  source?: { note: string; fields: { name: string; value: string }[] };
}

export interface MMedia {
  id: string;
  type: "image" | "video" | "gifv" | "audio" | "unknown";
  url: string;
  preview_url: string | null;
  remote_url?: string | null;
  description: string | null;
  meta?: { original?: { width?: number; height?: number; aspect?: number; duration?: number } };
}

export interface MCard {
  url: string;
  title: string;
  description: string;
  image: string | null;
  provider_name: string;
}

export interface MStatus {
  id: string;
  /** Emoji reactions, as Pleroma's API gives them (palm answers it too). */
  pleroma?: { emoji_reactions?: { name: string; count: number; me: boolean; url?: string }[] };
  created_at: string;
  in_reply_to_id: string | null;
  sensitive: boolean;
  spoiler_text: string;
  visibility: string;
  url: string | null;
  uri: string;
  replies_count: number;
  reblogs_count: number;
  favourites_count: number;
  favourited?: boolean;
  reblogged?: boolean;
  bookmarked?: boolean;
  content: string;
  reblog: MStatus | null;
  account: MAccount;
  media_attachments: MMedia[];
  card: MCard | null;
  mentions?: { id: string; username: string; url: string; acct: string }[];
  tags?: { name: string; url: string }[];
  edited_at?: string | null;
  language?: string | null;
  poll?: MPoll | null;
  application?: { name: string; website?: string | null } | null;
}

export interface MPoll {
  id: string;
  expires_at: string | null;
  expired: boolean;
  multiple: boolean;
  votes_count: number;
  voters_count: number | null;
  options: { title: string; votes_count: number | null }[];
  voted?: boolean;
  own_votes?: number[];
}

export interface Story {
  id: string;
  type: "photo" | "video";
  src: string;
  duration: number;
  seen: boolean;
  created_at: string;
}

export interface MNotification {
  id: string;
  type: string;
  created_at: string;
  account: MAccount;
  status?: MStatus;
}

export interface MList {
  id: string;
  title: string;
}

export interface MRelationship {
  id: string;
  following: boolean;
  followed_by: boolean;
  requested: boolean;
  blocking: boolean;
  muting: boolean;
}

export const mastodon = {
  instance: () => get<{ title: string; description: string; version: string; domain?: string; uri?: string }>("/api/v1/instance"),
  home: (max_id?: string) => get<MStatus[]>("/api/v1/timelines/home", { max_id, limit: 20 }),
  local: (max_id?: string) => get<MStatus[]>("/api/v1/timelines/public", { local: true, max_id, limit: 20 }),
  /** Everything palm has seen from other servers. */
  directory: (local: boolean, offset = 0) => get<MAccount[]>("/api/v1/directory", { local, order: "active", limit: 20, offset }),
  status: (id: string) => get<MStatus>(`/api/v1/statuses/${id}`),
  /** Earlier versions, oldest first, then the current one. A Lemmy post's carry its title and link. */
  history: (id: string | number) =>
    get<{ content: string; spoiler_text: string; created_at: string; title?: string | null; link_url?: string | null }[]>(`/api/v1/statuses/${id}/history`),
  deleteStatus: (id: string) => call<MStatus>("DELETE", `/api/v1/statuses/${id}`),
  statusSource: (id: string) => get<{ id: string; text: string; spoiler_text: string }>(`/api/v1/statuses/${id}/source`),
  editStatus: (id: string, status: string, spoiler_text = "") => put<MStatus>(`/api/v1/statuses/${id}`, { status, spoiler_text }),
  favouritedBy: (id: string) => get<MAccount[]>(`/api/v1/statuses/${id}/favourited_by`, { limit: 80 }),
  rebloggedBy: (id: string) => get<MAccount[]>(`/api/v1/statuses/${id}/reblogged_by`, { limit: 80 }),
  reportStatus: (account_id: string, status_id: string, comment: string) => post<unknown>("/api/v1/reports", { account_id, status_ids: [status_id], comment }),
  context: (id: string) => get<{ ancestors: MStatus[]; descendants: MStatus[] }>(`/api/v1/statuses/${id}/context`),
  followers: (id: string, max_id?: string) => get<MAccount[]>(`/api/v1/accounts/${id}/followers`, { max_id, limit: 40 }),
  following: (id: string, max_id?: string) => get<MAccount[]>(`/api/v1/accounts/${id}/following`, { max_id, limit: 40 }),
  lookup: (acct: string) => get<MAccount>("/api/v1/accounts/lookup", { acct }),
  accountStatuses: (id: string, max_id?: string, only_media = false) =>
    get<MStatus[]>(`/api/v1/accounts/${id}/statuses`, { max_id, limit: 20, exclude_replies: true, only_media: only_media || undefined }),
  /** Someone's posts with their replies, for picking the replies out. */
  accountPostsAndReplies: (id: string, max_id?: string) => get<MStatus[]>(`/api/v1/accounts/${id}/statuses`, { max_id, limit: 40 }),
  tag: (tag: string) => get<{ name: string; following?: boolean }>(`/api/v1/tags/${encodeURIComponent(tag)}`),
  followTag: (tag: string, on: boolean) => post<{ name: string; following?: boolean }>(`/api/v1/tags/${encodeURIComponent(tag)}/${on ? "follow" : "unfollow"}`),
  tagTimeline: (tag: string, max_id?: string) => get<MStatus[]>(`/api/v1/timelines/tag/${encodeURIComponent(tag)}`, { max_id, limit: 20 }),
  lists: () => get<MList[]>("/api/v1/lists"),
  createList: (title: string) => post<MList>("/api/v1/lists", { title }),
  renameList: (id: string, title: string) => put<MList>(`/api/v1/lists/${id}`, { title }),
  deleteList: (id: string) => call<null>("DELETE", `/api/v1/lists/${id}`),
  listAccounts: (id: string) => get<MAccount[]>(`/api/v1/lists/${id}/accounts`, { limit: 0 }),
  addToList: (id: string, accountId: string) => post<null>(`/api/v1/lists/${id}/accounts`, { account_ids: [accountId] }),
  removeFromList: (id: string, accountId: string) => call<null>("DELETE", `/api/v1/lists/${id}/accounts`, { json: { account_ids: [accountId] } }),
  listTimeline: (id: string, max_id?: string) => get<MStatus[]>(`/api/v1/timelines/list/${id}`, { max_id, limit: 20 }),
  searchFollowing: (q: string) => get<MAccount[]>("/api/v1/accounts/search", { q, following: true, limit: 10 }),
  blocks: () => get<MAccount[]>("/api/v1/blocks", { limit: 80 }),
  mutes: () => get<MAccount[]>("/api/v1/mutes", { limit: 80 }),
  block: (id: string, on: boolean) => post<MRelationship>(`/api/v1/accounts/${id}/${on ? "block" : "unblock"}`),
  mute: (id: string, on: boolean) => post<MRelationship>(`/api/v1/accounts/${id}/${on ? "mute" : "unmute"}`),
  relationships: (id: string) => get<MRelationship[]>("/api/v1/accounts/relationships", { "id[]": id }),
  follow: (id: string) => post<MRelationship>(`/api/v1/accounts/${id}/follow`),
  unfollow: (id: string) => post<MRelationship>(`/api/v1/accounts/${id}/unfollow`),
  notifications: (max_id?: string) => get<MNotification[]>("/api/v1/notifications", { max_id, limit: 30 }),
  bookmarks: () => get<MStatus[]>("/api/v1/bookmarks", { limit: 40 }),
  search: (q: string) =>
    get<{ accounts: MAccount[]; statuses: MStatus[]; hashtags: { name: string }[] }>("/api/v2/search", { q, resolve: true, limit: 20 }),
  favourite: (id: string, on: boolean) => post<MStatus>(`/api/v1/statuses/${id}/${on ? "favourite" : "unfavourite"}`),
  react: (id: string, emoji: string, on: boolean) => call<MStatus>(on ? "PUT" : "DELETE", `/api/v1/pleroma/statuses/${id}/reactions/${encodeURIComponent(emoji)}`),
  reblog: (id: string, on: boolean) => post<MStatus>(`/api/v1/statuses/${id}/${on ? "reblog" : "unreblog"}`),
  bookmark: (id: string, on: boolean) => post<MStatus>(`/api/v1/statuses/${id}/${on ? "bookmark" : "unbookmark"}`),
  publish: (s: {
    status: string;
    visibility: string;
    spoiler_text?: string;
    media_ids?: string[];
    in_reply_to_id?: string;
    sensitive?: boolean;
    poll?: { options: string[]; expires_in: number; multiple?: boolean };
  }) => post<MStatus>("/api/v1/statuses", s),
  vote: (pollId: string, choices: number[]) => post<MPoll>(`/api/v1/polls/${pollId}/votes`, { choices }),
  upload: (file: File, description?: string) => {
    const form = new FormData();
    form.set("file", file);
    if (description) form.set("description", description);
    return call<MMedia>("POST", "/api/v2/media", { form });
  },
  stories: () =>
    get<{ nodes: { id: string; user: { id: string; username: string; username_acct: string; avatar: string; local: boolean }; nodes: Story[]; seen: boolean }[] }>(
      "/api/pixelfed/v1/stories/carousel",
    ),
  storySeen: (id: string) => post<unknown>("/api/v1.1/stories/seen", { id }),
  verify: () => get<MAccount & { role?: { name: string } }>("/api/v1/accounts/verify_credentials"),
  updateProfile: (fields: { display_name?: string; note?: string; avatar?: File; header?: File; fields?: { name: string; value: string }[] }) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined && k !== "fields") form.set(k, v as string | Blob);
    // Mastodon's form keys; all four rows go, so emptied ones are removed.
    if (fields.fields) for (let i = 0; i < 4; i++) {
      form.set(`fields_attributes[${i}][name]`, fields.fields[i]?.name ?? "");
      form.set(`fields_attributes[${i}][value]`, fields.fields[i]?.value ?? "");
    }
    return call<MAccount>("PATCH", "/api/v1/accounts/update_credentials", { form });
  },
};

// --- Lemmy ----------------------------------------------------------------------

export interface LPerson {
  id: number;
  name: string;
  display_name?: string;
  avatar?: string;
  actor_id: string;
  local: boolean;
}

export interface LCommunity {
  id: number;
  name: string;
  title: string;
  description?: string;
  icon?: string;
  banner?: string;
  actor_id: string;
  local: boolean;
}

export interface LPost {
  id: number;
  name: string;
  url?: string;
  body?: string;
  thumbnail_url?: string;
  alt_text?: string;
  /** Set when the post is a video: the file to play. */
  embed_video_url?: string;
  url_content_type?: string;
  embed_title?: string;
  embed_description?: string;
  published: string;
  updated?: string;
  nsfw: boolean;
  ap_id: string;
  local: boolean;
  locked?: boolean;
  featured_community?: boolean;
  removed?: boolean;
  deleted?: boolean;
  community_id?: number;
}

export interface LPostView {
  post: LPost;
  creator: LPerson;
  community: LCommunity;
  counts: { comments: number; score: number; upvotes: number; downvotes: number; newest_comment_time?: string };
  hidden?: boolean;
  my_vote?: number;
  saved: boolean;
  subscribed?: string;
  /** The creator is an admin of their instance (palm knows its own), or moderates the community. */
  creator_is_admin?: boolean;
  creator_is_moderator?: boolean;
}

export interface LCommentView {
  comment: { id: number; content: string; published: string; updated?: string; path: string; deleted: boolean; removed: boolean; post_id: number; ap_id?: string };
  creator: LPerson;
  post: LPost;
  counts: { score: number; child_count: number };
  my_vote?: number;
  creator_is_admin?: boolean;
  creator_is_moderator?: boolean;
}

export interface LCommunityView {
  community: LCommunity;
  subscribed: string;
  counts: { subscribers: number; posts: number; comments: number; users_active_month?: number };
}

export const lemmy = {
  /** A local community's title, sidebar, icon and banner, for its moderators (a channel's too). */
  editCommunity: (c: { community_id: number; title?: string; description?: string; icon?: string; banner?: string }) =>
    put<{ community_view: LCommunityView }>("/api/v3/community", c),
  /** A picture for a community's icon or banner: its address here. */
  uploadImage: async (file: File) => {
    const form = new FormData();
    form.append("images[]", file);
    const r = await call<{ files: { file: string }[] }>("POST", "/pictrs/image", { form });
    return `${location.origin}/pictrs/image/${r.files[0]!.file}`;
  },
  posts: (q: { type_?: "All" | "Local" | "Subscribed"; sort?: string; page?: number; community_name?: string; liked_only?: boolean; disliked_only?: boolean; show_hidden?: boolean }) =>
    get<{ posts: LPostView[] }>("/api/v3/post/list", { limit: 20, sort: "New", ...q }),
  post: (id: string | number) => get<{ post_view: LPostView; community_view: LCommunityView; moderators: { moderator: LPerson }[] }>("/api/v3/post", { id }),
  /** A thread's comments to COMMENT_DEPTH; deeper branches load from their comment with `parent_id`. */
  comments: (post_id: string | number, sort = "Top", parent_id?: number) =>
    get<{ comments: LCommentView[] }>("/api/v3/comment/list", { post_id, sort, max_depth: COMMENT_DEPTH, limit: 200, type_: "All", parent_id }),
  comment: (id: string | number) => get<{ comment_view: LCommentView }>("/api/v3/comment", { id }),
  /** Comments you voted on: 1 up, -1 down. */
  votedComments: (score: 1 | -1, page = 1) =>
    get<{ comments: LCommentView[] }>("/api/v3/comment/list", { type_: "All", sort: "New", limit: 20, page, ...(score > 0 ? { liked_only: true } : { disliked_only: true }) }),
  /** A person's comments, newest first, as Lemmy's profile shows them. */
  personComments: (username: string, page = 1) => get<{ comments: LCommentView[] }>("/api/v3/user", { username, sort: "New", limit: 20, page }),
  // Admin: reports, removals, bans and blocked servers, as Lemmy apps' admin screens do them.
  postReports: () => get<{ post_reports: LReport[] }>("/api/v3/post/report/list", { unresolved_only: true, limit: 50 }),
  commentReports: () => get<{ comment_reports: LReport[] }>("/api/v3/comment/report/list", { unresolved_only: true, limit: 50 }),
  resolveReport: (kind: "post" | "comment", report_id: number) => put<unknown>(`/api/v3/${kind}/report/resolve`, { report_id, resolved: true }),
  remove: (kind: "post" | "comment", id: number, reason: string) =>
    post<unknown>(`/api/v3/${kind}/remove`, { [`${kind}_id`]: id, removed: true, reason }),
  ban: (person_id: number, ban: boolean, remove_data = false) => post<unknown>("/api/v3/user/ban", { person_id, ban, remove_data }),
  banned: () => get<{ banned: { person: LPerson }[] }>("/api/v3/user/banned"),
  person: (username: string) => get<{ person_view: { person: LPerson } }>("/api/v3/user", { username, limit: 1 }),
  instances: () => get<{ federated_instances: { blocked: { domain: string }[] } }>("/api/v3/federated_instances"),
  setBlockedServers: (domains: string[]) => put<unknown>("/api/v3/site", { blocked_instances: domains }),
  hidePost: (post_id: number, hide: boolean) => post<{ success: boolean }>("/api/v3/post/hide", { post_ids: [post_id], hide }),
  community: (name: string) => get<{ community_view: LCommunityView; moderators: { moderator: LPerson }[] }>("/api/v3/community", { name }),
  searchCommunities: (q: string) => get<{ communities: LCommunityView[] }>("/api/v3/search", { q, type_: "Communities", limit: 10 }),
  communityById: (id: number) => get<{ community_view: LCommunityView }>("/api/v3/community", { id }),
  communities: (type_: "Subscribed" | "Local" | "All" = "Subscribed", sort = "Active", page = 1) =>
    get<{ communities: LCommunityView[] }>("/api/v3/community/list", { type_, sort, limit: 50, page }),
  /** A pasted handle or URL (!name@host, @name@host, https://...), fetched from its server if palm doesn't know it. */
  site: () => get<LSite>("/api/v3/site"),
  resolve: (q: string) =>
    get<{ community?: LCommunityView; post?: LPostView; comment?: { comment: { id: number } }; person?: { person: LPerson } }>("/api/v3/resolve_object", { q }),
  follow: (community_id: number, follow: boolean) => post<{ community_view: LCommunityView }>("/api/v3/community/follow", { community_id, follow }),
  votePost: (post_id: number, score: number) => post<{ post_view: LPostView }>("/api/v3/post/like", { post_id, score }),
  voteComment: (comment_id: number, score: number) => post<{ comment_view: LCommentView }>("/api/v3/comment/like", { comment_id, score }),
  savePost: (post_id: number, save: boolean) => put<{ post_view: LPostView }>("/api/v3/post/save", { post_id, save }),
  reply: (post_id: number, content: string, parent_id?: number) =>
    post<{ comment_view: LCommentView }>("/api/v3/comment", { post_id, content, ...(parent_id ? { parent_id } : {}) }),
  createPost: (p: { community_id: number; name: string; url?: string; body?: string; nsfw?: boolean }) => post<{ post_view: LPostView }>("/api/v3/post", p),
  // The ⋯ menus: your own posts and comments, reports, and moderation.
  editPost: (p: { post_id: number; name?: string; body?: string; url?: string }) => put<{ post_view: LPostView }>("/api/v3/post", p),
  editComment: (comment_id: number, content: string) => put<{ comment_view: LCommentView }>("/api/v3/comment", { comment_id, content }),
  deleteItem: (kind: "post" | "comment", id: number, deleted: boolean) => post<unknown>(`/api/v3/${kind}/delete`, { [`${kind}_id`]: id, deleted }),
  setRemoved: (kind: "post" | "comment", id: number, removed: boolean, reason?: string) =>
    post<unknown>(`/api/v3/${kind}/remove`, { [`${kind}_id`]: id, removed, ...(reason ? { reason } : {}) }),
  lock: (post_id: number, locked: boolean) => post<{ post_view: LPostView }>("/api/v3/post/lock", { post_id, locked }),
  feature: (post_id: number, featured: boolean) => post<{ post_view: LPostView }>("/api/v3/post/feature", { post_id, featured, feature_type: "Community" }),
  report: (kind: "post" | "comment", id: number, reason: string) => post<unknown>(`/api/v3/${kind}/report`, { [`${kind}_id`]: id, reason }),
  banFromCommunity: (community_id: number, person_id: number, ban: boolean, reason?: string) =>
    post<unknown>("/api/v3/community/ban_user", { community_id, person_id, ban, ...(reason ? { reason } : {}) }),
  /** Who voted and which way: for the community's moderators and admins. */
  votes: async (kind: "post" | "comment", id: number, page = 1) => {
    const r = await get<{ post_likes?: LVote[]; comment_likes?: LVote[] }>(`/api/v3/${kind}/like/list`, { [`${kind}_id`]: id, page, limit: 50 });
    return r.post_likes ?? r.comment_likes ?? [];
  },
  /** The communities the signed-in person moderates. */
  moderates: async () => ((await get<{ my_user?: { moderates?: { community: LCommunity }[] } }>("/api/v3/site")).my_user?.moderates ?? []).map((m) => m.community.id),
};

export interface LVote {
  creator: LPerson;
  score: number;
}

// --- PeerTube -------------------------------------------------------------------

export interface PTVideo {
  id: number;
  uuid: string;
  shortUUID: string;
  name: string;
  description?: string | null;
  duration: number;
  views: number;
  likes: number;
  dislikes: number;
  publishedAt: string;
  isLocal: boolean;
  thumbnailPath: string | null;
  previewPath?: string | null;
  url?: string;
  channel: { id: number; name: string; displayName: string; host: string; url: string; avatars?: { path: string; fileUrl?: string }[] };
  account: { id: number; name: string; displayName: string; host: string; url: string };
  files?: { fileUrl: string; resolution: { id: number; label: string } }[];
  streamingPlaylists?: { playlistUrl: string; files: { fileUrl: string; resolution: { id: number; label: string } }[] }[];
  userRating?: string;
}

export interface PTChannel {
  id: number;
  name: string;
  displayName: string;
  description?: string | null;
  host: string;
  url: string;
  followersCount: number;
  avatars?: { path: string; fileUrl?: string }[];
  ownerAccount?: { name: string; host: string };
}

/** A PeerTube channel's handle: "name" here, "name@host" elsewhere. */
export const channelHandle = (c: { name: string; host: string }) => (c.host === location.host ? c.name : `${c.name}@${c.host}`);

/** How deep a thread loads at once: a comment at this depth with replies offers "more replies". */
export const COMMENT_DEPTH = 4;

export const peertube = {
  videos: (start = 0, localOnly = false, sort = "-publishedAt") =>
    get<{ total: number; data: PTVideo[] }>("/api/v1/videos", { start, count: 20, sort, isLocal: localOnly || undefined }),
  channels: () => get<{ total: number; data: PTChannel[] }>("/api/v1/video-channels", { count: 50 }),
  searchChannels: (search: string) => get<{ total: number; data: PTChannel[] }>("/api/v1/search/video-channels", { search, count: 20 }),
  mySubscriptions: () => get<{ total: number; data: PTChannel[] }>("/api/v1/users/me/subscriptions", { count: 100 }),
  subscribe: (handle: string) => post<void>("/api/v1/users/me/subscriptions", { uri: handle }),
  unsubscribe: (handle: string) => call<void>("DELETE", `/api/v1/users/me/subscriptions/${encodeURIComponent(handle)}`),
  subscriptions: (start = 0, sort = "-publishedAt") => get<{ total: number; data: PTVideo[] }>("/api/v1/users/me/subscriptions/videos", { start, count: 20, sort }),
  video: (id: string | number) => get<PTVideo>(`/api/v1/videos/${id}`),
  channel: (handle: string) => get<PTChannel & { videosCount?: number }>(`/api/v1/video-channels/${handle}`),
  channelVideosPage: (handle: string, start = 0) => get<{ total: number; data: PTVideo[] }>(`/api/v1/video-channels/${handle}/videos`, { start, count: 24, sort: "-publishedAt" }),
  channelVideos: (handle: string) => get<{ total: number; data: PTVideo[] }>(`/api/v1/video-channels/${handle}/videos`, { count: 10, sort: "-publishedAt" }),
  rate: (id: number, rating: "like" | "dislike" | "none") => put<void>(`/api/v1/videos/${id}/rate`, { rating }),
  me: () => get<{ username: string; videoQuota: number; account: { name: string } }>("/api/v1/users/me"),
  quotaUsed: () => get<{ videoQuotaUsed: number }>("/api/v1/users/me/video-quota-used"),
  myVideos: (start = 0) => get<{ total: number; data: PTVideo[] }>("/api/v1/users/me/videos", { start, count: 20, sort: "-publishedAt" }),
  accountChannels: (name: string) => get<{ total: number; data: (PTChannel & { videosCount?: number })[] }>(`/api/v1/accounts/${name}/video-channels`, { count: 20 }),
  config: () => get<{ videoStudio?: { enabled: boolean } }>("/api/v1/config"),
  /** PeerTube's studio cut: a runner trims the video, and its renditions are made again. */
  cut: (id: number, start?: number, end?: number) =>
    post<void>(`/api/v1/videos/${id}/studio/edit`, { tasks: [{ name: "cut", options: { ...(start !== undefined ? { start } : {}), ...(end !== undefined ? { end } : {}) } }] }),
  stats: () => get<PTStats>("/api/v1/server/stats"),
};

/** A report on a post or a comment, with what it's about. */
export interface LReport {
  post_report?: { id: number; reason: string; published: string };
  comment_report?: { id: number; reason: string; published: string };
  creator: LPerson;
  post_creator?: LPerson;
  comment_creator?: LPerson;
  post: LPost;
  comment?: { id: number; content: string };
}

/** Lemmy's site, for its figures. */
export interface LSite {
  site_view: {
    site: { name: string; description?: string; sidebar?: string; icon?: string; banner?: string };
    counts: { users: number; posts: number; comments: number; communities: number; users_active_month?: number };
  };
  /** The signed-in person's, with every community they're subscribed to. */
  my_user?: { follows: unknown[] };
}

/** PeerTube's server figures, as its apps' About pages show them. */
export interface PTStats {
  totalUsers: number;
  totalModerators?: number;
  totalLocalVideos: number;
  totalLocalVideoViews: number;
  totalLocalVideoComments: number;
  totalLocalVideoFilesSize: number;
  totalLocalVideoChannels?: number;
}

export function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) (n /= 1000), i++;
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

// --- helpers ----------------------------------------------------------------------

/** A Lemmy person or community as an acct: "name" here, "name@host" elsewhere. */
/** An address's host, or the text itself when it isn't one: never throws, since other servers send all sorts. */
export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^[a-z]+:\/\//i, "").split("/")[0] ?? "";
  }
}

export const acctOf = (x: { name: string; actor_id: string; local: boolean }) => (x.local ? x.name : `${x.name}@${hostOf(x.actor_id)}`);

/** Where a Mastodon status opens in the app. */
export const statusHref = (s: MStatus) => `/@${s.account.acct}/${s.id}`;

/** Who can see a status, as an icon and words. */
export const VISIBILITY: Record<string, { icon: string; label: string }> = {
  public: { icon: "globe", label: "Public" },
  unlisted: { icon: "unlisted", label: "Unlisted: public, but kept out of public timelines" },
  private: { icon: "lock", label: "Followers only" },
  direct: { icon: "at", label: "Direct: only the people mentioned" },
};

/**
 * Where a direct message opens: its conversation in Chat, with the other
 * person in it (the author, or whoever the signed-in person wrote to).
 */
export function directHref(s: MStatus, me: string | undefined): string {
  const other = s.account.id !== me ? s.account.id : s.mentions?.find((m) => m.id !== me)?.id;
  return other ? `/chat/dm/${other}` : "/chat";
}

export function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  if (s < 86400 * 365) return `${Math.floor(s / (86400 * 7))}w`;
  return `${Math.floor(s / (86400 * 365))}y`;
}

export function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export const count = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

// --- palm's own API ------------------------------------------------------------

export interface Vouch {
  url: string;
  vouched_at: string;
}

export interface Vouches {
  human_json: string;
  url: string;
  max: number;
  vouches: Vouch[];
}

/** palm's /api/palm/v1, for what no app's API covers. */
export const palm = {
  vouches: () => get<Vouches>("/api/palm/v1/vouches"),
  vouch: (url: string) => post<Vouch>("/api/palm/v1/vouches", { url }),
  unvouch: (url: string) => call<null>("DELETE", "/api/palm/v1/vouches", { query: { url } }),
  /** Who a person or site vouches for (null: no human.json found), and who palm knows vouches for them. */
  vouchesOf: (url: string) => get<{ url: string; vouches: string[] | null; vouched_by: string[] }>("/api/palm/v1/humans/vouches", { url }),
  /** Admins: what palm has cached about other servers. */
  cachedServers: () => get<{ servers: { host: string; counts: Record<string, number>; total: number; missingKeys: number }[] }>("/api/palm/v1/admin/cache"),
  /** Admins: forget one server's cache, or every server's with no host. */
  clearCache: (host?: string) => call<{ cleared: number }>("DELETE", "/api/palm/v1/admin/cache", host ? { query: { host } } : {}),
  admin: {
    people: (q = "", offset = 0) => get<AdminPerson[]>("/api/palm/v1/admin/people", { q, offset }),
    createPerson: (p: { username: string; password?: string; admin?: boolean; keys: ActorKeyPair[] }) =>
      post<{ person: AdminPerson; password?: string }>("/api/palm/v1/admin/people", p),
    personKeys: (id: string, keys: ActorKeyPair[]) => post<null>(`/api/palm/v1/admin/people/${id}/keys`, { keys }),
    aliases: (id: string, aliases: string[]) => call<null>("PUT", `/api/palm/v1/admin/people/${id}/aliases`, { json: { aliases } }),
    move: (id: string, target: string | null) => call<null>("PUT", `/api/palm/v1/admin/people/${id}/move`, { json: { target } }),
    role: (id: string, role: "user" | "admin") => call<null>("PUT", `/api/palm/v1/admin/people/${id}/role`, { json: { role } }),
    remove: (id: string, keepPosts: boolean) => call<null>("DELETE", `/api/palm/v1/admin/people/${id}`, keepPosts ? { query: { keep_posts: "true" } } : {}),
    exportPerson: (id: string) => get<Record<string, unknown>>(`/api/palm/v1/admin/people/${id}/export`),
    importFollows: (id: string, text: string, via?: "mastodon" | "lemmy") =>
      post<{ queued: number; hours: number }>(`/api/palm/v1/admin/people/${id}/import`, { text, ...(via ? { via } : {}) }),
    communities: () => get<{ id: string; name: string; title: string; created_at: string; keys: string[] }[]>("/api/palm/v1/admin/communities"),
    createCommunity: (c: { name: string; title?: string; description?: string; keys: ActorKeyPair[] }) =>
      post<{ id: string; name: string; title: string }>("/api/palm/v1/admin/communities", c),
    communityKeys: (id: string, keys: ActorKeyPair[]) => post<null>(`/api/palm/v1/admin/communities/${id}/keys`, { keys }),
    invites: () => get<{ code: string; created_at: string; used_at: string | null; used_by: string | null }[]>("/api/palm/v1/admin/invites"),
    createInvites: (invites: ActorKeyPair[][]) => post<{ codes: string[] }>("/api/palm/v1/admin/invites", { invites }),
    withdrawInvite: (code: string) => call<null>("DELETE", `/api/palm/v1/admin/invites/${encodeURIComponent(code)}`),
    spareKeys: () => get<{ count: number }>("/api/palm/v1/admin/spare-keys"),
    addSpareKeys: (keySets: ActorKeyPair[][]) => post<{ count: number }>("/api/palm/v1/admin/spare-keys", { key_sets: keySets }),
    video: () => get<AdminVideo>("/api/palm/v1/admin/video"),
    videoQuota: (id: string, mb: number | null) =>
      call<{ quota_mb: number | null; quota_bytes: number }>("PUT", `/api/palm/v1/admin/people/${id}/video-quota`, { json: { mb } }),
    retryJob: (uuid: string) => post<{ ok: true }>(`/api/palm/v1/admin/video/jobs/${encodeURIComponent(uuid)}/retry`, {}),
    diagnostics: () => get<{ bindings: Record<string, boolean>; backlog: Record<string, number> }>("/api/palm/v1/admin/diagnostics"),
  },
};

export interface AdminVideo {
  uploads: boolean;
  transcoder: "stream" | "runner" | null;
  frames: boolean;
  default_quota_mb: number;
  people: { id: string; username: string; used_bytes: number; videos: number; quota_mb: number | null; quota_bytes: number }[];
  runners: { id: number; name: string; description: string | null; last_contact: string | null; created_at: string; working: number }[];
  jobs: {
    counts: Record<string, number>;
    recent: {
      uuid: string;
      post_id: string;
      type: string;
      resolution: number;
      state: string;
      progress: number | null;
      failures: number;
      error: string | null;
      runner: string | null;
      updated_at: string | null;
    }[];
  };
}

export interface ActorKeyPair {
  algorithm: "RSASSA-PKCS1-v1_5" | "Ed25519";
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
}

export interface AdminPerson {
  id: string;
  username: string;
  display_name: string | null;
  role: "user" | "admin";
  created_at: string;
  banned: boolean;
  deleted: boolean;
  also_known_as: string[];
  moved_to: string | null;
  keys: string[];
}

/** A URL as human.json compares them (palm stores them so too). */
export function humanUrl(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Whether a Lemmy post's link is a picture: its type, its extension, or an upload's address. */
export const isImageLink = (p: { url?: string | undefined; url_content_type?: string | undefined }) =>
  !!p.url && (p.url_content_type?.startsWith("image/") || /\.(jpe?g|png|gif|webp|avif)(\?|$)/i.test(p.url) || /\/pictrs\/image\/[^/?]+$/.test(p.url));
