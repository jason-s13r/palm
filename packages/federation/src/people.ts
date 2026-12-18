import { type Context } from "@fedify/fedify";
import { Temporal } from "temporal-polyfill";
import { Endpoints, Hashtag, Image, Link, PropertyValue, Object as APObject, Person, QuoteAuthorization, Tombstone } from "@fedify/fedify/vocab";
import { HARMONY_COMPAT_VERSION, nodeinfoVersion, presentationFor, urls, type RequestContext } from "@palm/core";
import {
  quoteAuthorization,
  featuredTags,
  pinnedPosts,
  accountById,
  accountForLogin,
  actorKeys,
  countAccounts,
  countFollowers,
  countLocalPosts,
  countPosts,
  followers,
  postByIdAny,
  postsByAccount,
  type Account,
} from "@palm/db";
import { registerInbox } from "./inbox.ts";
import { actorUri, createFor, objectFor, postParts, postUri, quoteAuthorizationUri } from "./objects.ts";
import { importJwkCached } from "./keys.ts";
import { peopleBuilder as builder, identifierOf, recipient } from "./shared.ts";

/**
 * People, on the bare domain:
 *
 *   /.well-known/webfinger   acct:name@domain -> the actor
 *   /users/{name}            the Person actor
 *   /users/{name}/inbox      its inbox; /inbox is the shared inbox
 *   /users/{name}/followers  its followers collection
 *   /users/{name}/outbox     its posts, as Create activities
 *   /objects/{id}            a post: a Note, or a Lemmy post as a Page
 *   /nodeinfo/2.1            software and usage, via /.well-known/nodeinfo
 *
 * These paths are the URL scheme in @palm/core's `urls`, and permanent.
 */

/** The local account behind an actor identifier, on the domain this request is for. */
async function accountFor(ctx: RequestContext, identifier: string): Promise<Account | null> {
  return (await accountForLogin(ctx.bindings.DB, ctx.domain.domain, identifier))?.account ?? null;
}

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A field's value as Mastodon writes one: text, its web addresses as rel="me" links (which Mastodon checks for verification). */
function fieldValueHtml(value: string): string {
  return escapeHtml(value).replace(/https?:\/\/[^\s<>"]+[^\s<>".,;:!?)]/g, (url) => `<a href="${url}" rel="me nofollow noopener noreferrer" target="_blank">${url.replace(/^https?:\/\/(www\.)?/, "")}</a>`);
}

/** A local account as a Person. */
export async function personFor(ctx: Context<RequestContext>, account: Account): Promise<Person> {
  const identifier = identifierOf(account);
  const keys = await ctx.getActorKeyPairs(identifier);
  return new Person({
    id: ctx.getActorUri(identifier),
    preferredUsername: account.username,
    name: account.displayName ?? account.username,
    summary: account.bio ?? null,
    // The profile page, as Mastodon's actors link theirs.
    url: new URL(`/@${encodeURIComponent(account.username)}`, `https://${account.domain}`),
    inbox: ctx.getInboxUri(identifier),
    endpoints: new Endpoints({ sharedInbox: ctx.getInboxUri() }),
    followers: ctx.getFollowersUri(identifier),
    // Lemmy refuses actors without an outbox.
    outbox: ctx.getOutboxUri(identifier),
    manuallyApprovesFollowers: account.locked,
    aliases: account.alsoKnownAs.map((id) => new URL(id)),
    successor: account.movedTo ? new URL(account.movedTo) : null,
    featured: ctx.getFeaturedUri(identifier),
    featuredTags: ctx.getFeaturedTagsUri(identifier),
    discoverable: true,
    // Profile fields as Mastodon sends them (PropertyValue, its value as HTML),
    // and their human.json (codeberg.org/robida/human.json) for software that
    // reads it from the actor rather than the profile page. Bots have none.
    attachments: [
      ...account.fields.map((f) => new PropertyValue({ name: f.name, value: fieldValueHtml(f.value) })),
      ...(account.actorType !== "Service" && !account.banned
        ? [new Link({ href: new URL(`/@${encodeURIComponent(account.username)}/human.json`, `https://${account.domain}`), rel: "human-json", mediaType: "application/json" })]
        : []),
    ],
    icon: new Image({
      url: new URL(account.avatarUrl ?? urls.avatar(ctx.data.domain.domain, urls.user(account.domain, account.username))),
      mediaType: account.avatarUrl ? null : "image/png",
    }),
    ...(account.headerUrl ? { image: new Image({ url: new URL(account.headerUrl) }) } : {}),
    published: Temporal.Instant.fromEpochMilliseconds(account.createdAt * 1000),
    publicKey: keys[0]?.cryptographicKey ?? null,
    assertionMethods: keys.map((k) => k.multikey),
  });
}

builder
  .setActorDispatcher("/users/{identifier}", async (ctx, identifier) => {
    const account = await accountFor(ctx.data, identifier);
    if (account?.deleted) return new Tombstone({ id: ctx.getActorUri(identifier) });
    return account ? personFor(ctx, account) : null;
  })
  .setKeyPairsDispatcher(async (ctx, identifier) => {
    const account = await accountFor(ctx.data, identifier);
    if (!account) return [];
    const stored = await actorKeys(ctx.data.bindings.DB, account.id);
    // RSA first: it's what Lemmy and Mastodon verify HTTP Signatures with.
    stored.sort((a, b) => (a.algorithm === "RSASSA-PKCS1-v1_5" ? -1 : b.algorithm === "RSASSA-PKCS1-v1_5" ? 1 : 0));
    return Promise.all(
      stored.map(async (k) => ({
        privateKey: await importJwkCached(k.privateJwk, "private"),
        publicKey: await importJwkCached(k.publicJwk, "public"),
      })),
    );
  });

// Pinned posts and featured hashtags, which Mastodon shows on profiles.
builder.setFeaturedDispatcher("/users/{identifier}/featured", async (ctx, identifier) => {
  const account = await accountFor(ctx.data, identifier);
  if (!account) return null;
  const items = [];
  for (const post of await pinnedPosts(ctx.data.bindings.DB, account.id)) {
    if (post.visibility !== "public" && post.visibility !== "unlisted") continue;
    const parts = await postParts(ctx.data.bindings.DB, post.id);
    if (parts) items.push(objectFor(parts));
  }
  return { items };
});

builder.setFeaturedTagsDispatcher("/users/{identifier}/collections/tags", async (ctx, identifier) => {
  const account = await accountFor(ctx.data, identifier);
  if (!account) return null;
  const tags = await featuredTags(ctx.data.bindings.DB, account.id);
  return { items: tags.map((t) => new Hashtag({ href: new URL(urls.tag(account.domain, t.tag)), name: `#${t.tag}` })) };
});

builder
  .setFollowersDispatcher("/users/{identifier}/followers", async (ctx, identifier) => {
    const account = await accountFor(ctx.data, identifier);
    if (!account) return null;
    return { items: (await followers(ctx.data.bindings.DB, account.id)).map(recipient) };
  })
  .setCounter(async (ctx, identifier) => {
    const account = await accountFor(ctx.data, identifier);
    return account ? countFollowers(ctx.data.bindings.DB, account.id) : 0;
  });

// A post, readable by anyone when it's public or unlisted. Followers-only
// posts reach followers by delivery and aren't served here yet. A deleted
// post is a Tombstone (410), so other servers can tell it from an outage.
builder.setObjectDispatcher(APObject, "/objects/{id}", async (ctx, { id }) => {
  if (!/^\d+$/.test(id)) return null;
  const post = await postByIdAny(ctx.data.bindings.DB, Number(id));
  if (post?.deleted && !post.apId && post.reblogOf === null && (post.visibility === "public" || post.visibility === "unlisted")) {
    const author = await accountById(ctx.data.bindings.DB, post.accountId);
    if (author && !author.apId && author.domain === ctx.data.domain.domain) return new Tombstone({ id: postUri(post, author) });
    return null;
  }
  if (!post || post.deleted || post.apId || post.reblogOf !== null || (post.visibility !== "public" && post.visibility !== "unlisted")) return null;
  const parts = await postParts(ctx.data.bindings.DB, post.id);
  if (!parts || parts.author.domain !== ctx.data.domain.domain) return null;
  return objectFor(parts);
});

// An approval for another server's post to quote one here. It stays
// readable while the approval stands, so the quote can be checked.
builder.setObjectDispatcher(QuoteAuthorization, "/users/{identifier}/quotes/{id}", async (ctx, { identifier, id }) => {
  if (!/^\d+$/.test(id)) return null;
  const db = ctx.data.bindings.DB;
  const found = await quoteAuthorization(db, Number(id));
  if (!found) return null;
  const parts = await postParts(db, found.postId);
  if (!parts || parts.post.apId || parts.author.username !== identifier || parts.author.domain !== ctx.data.domain.domain) return null;
  return new QuoteAuthorization({
    id: quoteAuthorizationUri(parts.author, found.id),
    attribution: actorUri(parts.author),
    interactingObject: new URL(found.quotingId),
    interactionTarget: postUri(parts.post, parts.author),
  });
});

const OUTBOX_PAGE = 20;

// The actor's public and unlisted posts, newest first, in pages. The cursor is
// the ID to page below; "top" is the newest page.
builder
  .setOutboxDispatcher("/users/{identifier}/outbox", async (ctx, identifier, cursor) => {
    if (cursor === null) return null;
    const account = await accountFor(ctx.data, identifier);
    if (!account) return null;
    const maxId = cursor === "top" ? undefined : Number(cursor);
    if (maxId !== undefined && !Number.isInteger(maxId)) return null;
    const posts = await postsByAccount(ctx.data.bindings.DB, account.id, ["public", "unlisted"], { maxId, limit: OUTBOX_PAGE });
    const items = [];
    for (const post of posts) {
      if (post.reblogOf !== null) continue;
      const parts = await postParts(ctx.data.bindings.DB, post.id);
      if (parts) items.push(createFor(parts));
    }
    const last = posts.at(-1);
    return { items, nextCursor: posts.length === OUTBOX_PAGE && last ? String(last.id) : null };
  })
  .setFirstCursor(() => "top")
  .setCounter(async (ctx, identifier) => {
    const account = await accountFor(ctx.data, identifier);
    return account ? countPosts(ctx.data.bindings.DB, account.id) : 0;
  });

registerInbox(builder, "/users/{identifier}/inbox", "/inbox");

// palm answers as itself, except to the clients in @palm/core's PRESENTATIONS
// that need another software's name: Lemmy apps (Voyager) check the handle's
// domain for a Lemmy server before they'll use it, so they're told Lemmy, with
// palm's version as build metadata ("0.19.9+palm.0.2.0"; see nodeinfoVersion).
builder.setNodeInfoDispatcher("/nodeinfo/2.1", async (ctx) => ({
  software: {
    ...(() => {
      switch (presentationFor(ctx.request.headers)) {
        case "lemmy":
          return { name: "lemmy", version: nodeinfoVersion(ctx.data.version) };
        case "harmony":
          return { name: "harmony", version: `${HARMONY_COMPAT_VERSION}+palm.${ctx.data.version}` };
        default:
          return { name: "palm", version: ctx.data.version };
      }
    })(),
    repository: new URL("https://github.com/jason-s13r/palm"),
    homepage: new URL("https://github.com/jason-s13r/palm"),
  },
  protocols: ["activitypub"],
  openRegistrations: false,
  usage: {
    users: { total: await countAccounts(ctx.data.bindings.DB, ctx.data.domain.domain) },
    localPosts: await countLocalPosts(ctx.data.bindings.DB, ctx.data.domain.domain),
    localComments: 0,
  },
  // Harmony reads features to tell which instances host and join chat servers.
  metadata: {
    nodeName: ctx.data.config.instance.name,
    palm: { version: ctx.data.version },
    features: ["discord_like_servers", "emoji_reactions", "mastodon_compatible", "server_directory"],
    serverDirectory: `https://${ctx.data.domain.domain}/servers/directory`,
  },
}));


