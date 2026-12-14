import { ChatMessage, Collection, Create, Document, Question, Hashtag, InteractionPolicy, InteractionRule, Link, Mention, Note, Page, PUBLIC_COLLECTION, Source, Tombstone, type Object as APObject } from "@fedify/fedify/vocab";
import { postApId, urls, type PostIdentity } from "@palm/core";
import {
  pollsFor,
  type Poll,
  accountById,
  accountsByIds,
  communityById,
  effectiveQuotePolicy,
  mediaForPosts,
  mentionedIds,
  postById,
  postByIdAny,
  tagsFor,
  type Account,
  type Community,
  type Media,
  type Post,
} from "@palm/db";
import { Temporal } from "temporal-polyfill";

/** An account's ActivityPub ID: its own if remote, else from its local domain. */
export const actorUri = (account: Pick<Account, "apId" | "domain" | "username">) =>
  new URL(account.apId ?? urls.user(account.domain, account.username));

export const followersUri = (account: Pick<Account, "apId" | "domain" | "username">) => new URL(`${actorUri(account).href}/followers`);

export const communityUri = (community: Pick<Community, "apId" | "domain" | "name">) =>
  new URL(community.apId ?? urls.community(community.domain, community.name));

/** A post's ActivityPub ID: its own if remote, else as it was minted on its author's domain (postApId). */
/** An approval for another post to quote one of this account's. */
export const quoteAuthorizationUri = (account: Pick<Account, "apId" | "domain" | "username">, id: number) => new URL(`${actorUri(account).href}/quotes/${id}`);

/**
 * Who may quote a status, for other servers (Mastodon 4.5's canQuote):
 * anyone, the followers, or the author alone. Approval is automatic for
 * whoever it names; anyone else is turned down.
 */
export function quotePolicyFor(post: Post, author: Account): InteractionPolicy {
  const policy = effectiveQuotePolicy(post, author.quotePolicy);
  const approved = policy === "public" ? PUBLIC_COLLECTION : policy === "followers" ? followersUri(author) : actorUri(author);
  return new InteractionPolicy({ canQuote: new InteractionRule({ automaticApprovals: [approved] }) });
}

/** The ID palm gives the QuoteRequest it sends for a post that quotes another server's. */
export const quoteRequestId = (postId: URL) => new URL("#quote-request", postId);

export const postUri = (post: PostIdentity, author: Pick<Account, "domain">) => new URL(postApId(author.domain, post));

const instant = (seconds: number) => Temporal.Instant.fromEpochMilliseconds(seconds * 1000);

/** Everything an outgoing object about a post needs, looked up once. */
export interface PostParts {
  post: Post;
  author: Account;
  community: Community | null;
  parent: { post: Post; author: Account } | null;
  media: Media[];
  mentions: Account[];
  tags: string[];
  poll: Poll | null;
}

/** Loads a post and what its object needs; deleted posts too, for Delete. */
export async function postParts(db: D1Database, postId: number): Promise<PostParts | null> {
  const post = await postByIdAny(db, postId);
  if (!post) return null;
  const [author, community, parentPost, media, mentioned, tags, polls] = await Promise.all([
    accountById(db, post.accountId),
    post.communityId ? communityById(db, post.communityId) : Promise.resolve(null),
    post.parentId ? postById(db, post.parentId) : Promise.resolve(null),
    mediaForPosts(db, [post.id]),
    mentionedIds(db, [post.id]),
    tagsFor(db, [post.id]),
    pollsFor(db, [post.id]),
  ]);
  if (!author) return null;
  const parentAuthor = parentPost ? await accountById(db, parentPost.accountId) : null;
  const mentions = [...(await accountsByIds(db, mentioned.get(post.id) ?? [])).values()];
  return {
    post,
    author,
    community,
    parent: parentPost && parentAuthor ? { post: parentPost, author: parentAuthor } : null,
    media: media.get(post.id) ?? [],
    mentions,
    tags: tags.get(post.id) ?? [],
    poll: polls.get(post.id) ?? null,
  };
}

/** Who a post is addressed to. Lemmy posts and comments go to their community. */
export function addressing(parts: PostParts): { tos: URL[]; ccs: URL[] } {
  const { post, author, community, parent, mentions } = parts;
  const people = [...mentions.map(actorUri), ...(parent && parent.author.id !== author.id ? [actorUri(parent.author)] : [])];
  if (community) {
    // Lemmy: posts and comments go to the public, with the community and
    // whoever they mention or answer copied in, as Lemmy sends them. Lemmy
    // 0.19 can't read a Create or Update of a Page or Note without a cc (and
    // Fedify leaves an empty one out), so the community goes there.
    return { tos: [PUBLIC_COLLECTION], ccs: [communityUri(community), ...people] };
  }
  const followers = followersUri(author);
  switch (post.visibility) {
    case "public":
      return { tos: [PUBLIC_COLLECTION], ccs: [followers, ...people] };
    case "unlisted":
      return { tos: [followers], ccs: [PUBLIC_COLLECTION, ...people] };
    case "private":
      return { tos: [followers, ...people], ccs: [] };
    case "direct":
      return { tos: people, ccs: [] };
  }
}

/**
 * A post as an ActivityPub object: a Lemmy post is a Page with a title, a
 * comment or a status is a Note.
 */
/** Lemmy people live at /u/name. */
const isLemmyPerson = (a: Account) => a.apId !== null && /\/u\/[^/]+$/.test(a.apId);

export function objectFor(parts: PostParts): Note | Page | ChatMessage | Question {
  const { post, author, community, parent, media, mentions } = parts;
  const id = postUri(post, author);
  const attachments: (Document | Link)[] = media.map(
    (m) =>
      new Document({
        url: new URL(urls.media(author.domain, m.file)),
        mediaType: m.contentType,
        name: m.description,
        ...(m.width && m.height ? { width: m.width, height: m.height } : {}),
      }),
  );
  // Lemmy carries a link post's link as a Link attachment.
  if (post.linkUrl && !media.some((m) => post.linkUrl?.endsWith(m.file))) attachments.unshift(new Link({ href: new URL(post.linkUrl) }));
  const values = {
    id,
    url: id,
    // A quoted post, as Misskey (quoteUrl) and Mastodon (quote) read it, with
    // its author's approval once there is one.
    ...(post.quoteOf ? { quoteUrl: new URL(post.quoteOf), quote: new URL(post.quoteOf) } : {}),
    ...(post.quoteAuthorization ? { quoteAuthorization: new URL(post.quoteAuthorization) } : {}),
    ...(community ? {} : { interactionPolicy: quotePolicyFor(post, author) }),
    attribution: actorUri(author),
    ...addressing(parts),
    ...(community ? { audience: communityUri(community) } : {}),
    content: post.contentHtml,
    mediaType: "text/html",
    // Lemmy apps edit Markdown; give them the source as written.
    ...(community ? { source: new Source({ content: post.contentSource, mediaType: "text/markdown" }) } : {}),
    summary: post.spoilerText || null,
    sensitive: post.sensitive,
    published: instant(post.createdAt),
    ...(post.updatedAt ? { updated: instant(post.updatedAt) } : {}),
    replyTarget: parent ? postUri(parent.post, parent.author) : post.inReplyTo ? new URL(post.inReplyTo) : null,
    attachments,
    tags: [
      ...mentions.map((m) => new Mention({ href: actorUri(m), name: `@${m.username}@${m.domain}` })),
      ...parts.tags.map((t) => new Hashtag({ href: new URL(urls.tag(author.domain, t)), name: `#${t}` })),
    ],
  };
  if (post.title && post.rootId === null) return new Page({ ...values, name: post.title });
  // A poll is a Question; each option a Note counting its votes.
  if (parts.poll) {
    const options = parts.poll.options.map((o) => new Note({ name: o.title, replies: new Collection({ totalItems: o.votes }) }));
    return new Question({
      ...values,
      ...(parts.poll.multiple ? { inclusiveOptions: options } : { exclusiveOptions: options }),
      ...(parts.poll.expiresAt ? { endTime: instant(parts.poll.expiresAt) } : {}),
      voters: parts.poll.votersCount ?? 0,
    });
  }
  // A direct message to one person on Lemmy is a Lemmy private message.
  const [only] = mentions;
  if (post.visibility === "direct" && !parent && !post.inReplyTo && mentions.length === 1 && only && isLemmyPerson(only)) {
    return new ChatMessage({ ...values, tags: [], source: new Source({ content: post.contentSource, mediaType: "text/markdown" }) });
  }
  return new Note(values);
}

export function createFor(parts: PostParts): Create {
  const object = objectFor(parts);
  return new Create({
    id: new URL(`${object.id!.href}#create`),
    actor: actorUri(parts.author),
    ...addressing(parts),
    ...(parts.community ? { audience: communityUri(parts.community) } : {}),
    published: object.published,
    object,
  });
}

export const tombstoneFor = (parts: PostParts): APObject => new Tombstone({ id: postUri(parts.post, parts.author) });
