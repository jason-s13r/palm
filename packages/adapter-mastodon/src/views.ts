import type { RequestContext } from "@palm/core";
import { transcoderOf, urls } from "@palm/core";
import type { Account } from "@palm/db";

/**
 * Mastodon's JSON shapes, hand-written from the API docs
 * (docs.joinmastodon.org/entities). Only the fields apps rely on.
 */

/** The Mastodon version palm reports, in the form compatible servers use. */
export const MASTODON_VERSION = "4.3.0";
export const versionString = (palmVersion: string) => `${MASTODON_VERSION} (compatible; palm ${palmVersion})`;

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
// Mastodon reports account creation as midnight UTC on the day.
const day = (seconds: number) => `${new Date(seconds * 1000).toISOString().slice(0, 10)}T00:00:00.000Z`;

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** palm's own picture, for the instance and anything else without one. */
export const avatarUrl = (host: string) => `https://${host}/palm/avatar.png`;

/** Counts shown on a profile. Left out, they read as zero. */
export interface AccountStats {
  statuses: number;
  followers: number;
  following: number;
  lastStatusAt: number | null;
}

/**
 * An account's profile page, on the API host as Mastodon does it. Apps rely on
 * this: the Mastodon iOS app finds the signed-in account by matching this
 * URL's host to the server it signed in to. The ActivityPub ID is `uri`.
 */
export const profileUrl = (ctx: RequestContext, username: string) => `https://${ctx.host}/@${encodeURIComponent(username)}`;

export function account(ctx: RequestContext, a: Account, stats?: AccountStats, moved?: object | null) {
  const local = a.apId === null;
  // Other servers' pictures come through palm's media cache.
  const viaCache = (url: string | null) => (url && !local ? urls.proxy(ctx.domain.domain, url) : url);
  const uri = a.apId ?? urls.user(a.domain, a.username);
  // Mastodon's API has no "no picture": accounts without one get a pattern of their own.
  const avatar = viaCache(a.avatarUrl) ?? urls.avatar(ctx.host, uri);
  const header = viaCache(a.headerUrl) ?? urls.header(ctx.host);
  return {
    id: String(a.id),
    username: a.username,
    // Mastodon writes local accounts by name alone, remote ones with their host.
    acct: local ? a.username : `${a.username}@${a.domain}`,
    display_name: a.displayName ?? a.username,
    locked: a.locked,
    bot: a.actorType === "Service",
    discoverable: true,
    indexable: false,
    group: false,
    created_at: day(a.createdAt),
    // Local bios are plain text; remote ones arrive as (sanitised) HTML.
    note: a.bio ? (local ? `<p>${escapeHtml(a.bio)}</p>` : a.bio) : "",
    url: local ? profileUrl(ctx, a.username) : (a.profileUrl ?? a.apId!),
    uri,
    avatar,
    avatar_static: avatar,
    header,
    header_static: header,
    followers_count: stats?.followers ?? 0,
    following_count: stats?.following ?? 0,
    statuses_count: stats?.statuses ?? 0,
    last_status_at: stats?.lastStatusAt ? iso(stats.lastStatusAt).slice(0, 10) : null,
    hide_collections: false,
    // The account it moved to: apps show a "moved" banner pointing there.
    ...(moved ? { moved } : {}),
    noindex: true,
    emojis: [],
    // Highlighted roles show as a badge on profiles (Mastodon 4): this server's admins.
    roles: local && a.role === "admin" ? [{ id: "3", name: "Admin", color: "" }] : [],
    fields: a.fields.map((f) => ({ name: local ? escapeHtml(f.name) : f.name, value: local ? fieldHtml(f.value) : f.value, verified_at: null })),
  };
}

/** A field written here, as Mastodon shows one: text, with web addresses as links (rel="me", for verifying). */
export function fieldHtml(value: string): string {
  return escapeHtml(value).replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g, (url) => {
    const shown = url.replace(/^https?:\/\/(www\.)?/, "");
    return `<a href="${url}" rel="me nofollow noopener noreferrer" target="_blank">${shown}</a>`;
  });
}

export function credentialAccount(ctx: RequestContext, a: Account, stats?: AccountStats) {
  return {
    ...account(ctx, a, stats),
    source: {
      privacy: "public",
      sensitive: false,
      language: "",
      note: a.bio ?? "",
      fields: a.fields.map((f) => ({ name: f.name, value: f.value, verified_at: null })),
      follow_requests_count: 0,
      hide_collections: false,
      discoverable: true,
      indexable: false,
      // Who may quote new posts unless a post says otherwise (Mastodon 4.5).
      quote_policy: a.quotePolicy,
    },
    role:
      a.role === "admin"
        ? { id: "3", name: "Owner", color: "", permissions: "1", highlighted: true }
        : { id: "-99", name: "", color: "", permissions: "0", highlighted: false },
  };
}

/** What media this deployment takes: more video formats, and bigger, when something can transcode them. */
export function mediaLimits(ctx: RequestContext) {
  const transcoder = transcoderOf(ctx.bindings) !== null;
  return {
    types: ["image/jpeg", "image/png", "image/gif", "image/webp", "video/mp4", "video/webm", "video/quicktime", ...(transcoder ? ["video/x-matroska", "video/x-msvideo", "video/3gpp", "video/x-m4v", "video/mpeg", "video/ogg"] : [])],
    videoSize: transcoder ? 75 * 1024 * 1024 : 40 * 1024 * 1024,
    transcoder,
  };
}

const configuration = (host: string, media: ReturnType<typeof mediaLimits>) => ({
  urls: { streaming: `wss://${host}` },
  vapid: { public_key: "" },
  accounts: { max_featured_tags: 10, max_pinned_statuses: 5 },
  statuses: { max_characters: 5000, max_media_attachments: 4, characters_reserved_per_url: 23 },
  media_attachments: {
    supported_mime_types: media.types,
    image_size_limit: 10_485_760,
    image_matrix_limit: 16_777_216,
    video_size_limit: media.videoSize,
    video_frame_rate_limit: 60,
    video_matrix_limit: 8_294_400,
  },
  polls: { max_options: 4, max_characters_per_option: 50, min_expiration: 300, max_expiration: 2_629_746 },
  translation: { enabled: false },
});

export function instanceV2(ctx: RequestContext, palmVersion: string, users: number) {
  const { instance } = ctx.config;
  return {
    domain: ctx.domain.domain,
    title: instance.name,
    version: versionString(palmVersion),
    source_url: "https://github.com/jason-s13r/palm",
    description: instance.description ?? "",
    usage: { users: { active_month: users } },
    thumbnail: { url: avatarUrl(ctx.host) },
    icon: [],
    languages: ["en"],
    configuration: configuration(ctx.host, mediaLimits(ctx)),
    registrations:
      ctx.config.registration === "invite"
        ? { enabled: true, approval_required: false, message: "Sign-up needs an invite code: put it in the reason field.", url: null }
        : { enabled: false, approval_required: false, message: null, url: null },
    api_versions: { mastodon: 2 },
    contact: { email: instance.contact ?? "", account: null },
    rules: [],
  };
}

export function instanceV1(ctx: RequestContext, palmVersion: string, users: number) {
  const { instance } = ctx.config;
  return {
    uri: ctx.domain.domain,
    title: instance.name,
    short_description: instance.description ?? "",
    description: instance.description ?? "",
    email: instance.contact ?? "",
    version: versionString(palmVersion),
    urls: { streaming_api: `wss://${ctx.host}` },
    stats: { user_count: users, status_count: 0, domain_count: 0 },
    thumbnail: avatarUrl(ctx.host),
    languages: ["en"],
    registrations: ctx.config.registration === "invite",
    approval_required: false,
    invites_enabled: false,
    configuration: configuration(ctx.host, mediaLimits(ctx)),
    contact_account: null,
    rules: [],
  };
}

export { escapeHtml, iso };
