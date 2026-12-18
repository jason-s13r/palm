import { handleLemmy } from "@palm/adapter-lemmy";
import { handleMastodon, publishDueStatuses } from "@palm/adapter-mastodon";
import { backfillRunnerJobs, handlePeerTube, queueAttachmentTranscodes, isPeerTubePath, runnerSocket, videoMaintenance } from "@palm/adapter-peertube";
import {
  activitySink,
  handleFederation,
  isChatPath,
  serveChat,
  processQueueMessage,
  serveStory,
  serveVideoObject,
  type QueueBody,
} from "@palm/federation";
import { contextScope, defineConfig, enterContext, LOCAL_POST_PATH, normaliseHost, presentationFor, resolveSurface, type DomainConfig, type PalmBindings, type PalmConfig, type RequestContext } from "@palm/core";
import { claimFollowImports, deleteMedia, domainOf, mediaById, migrate, pendingDeletes, pendingMoves, prune, pruneRemoteChat, removeEndedStories } from "@palm/db";
import { handleChatWebhook, handlePalmApi, handleWeb, isChatWebhookPath, isPalmApiPath } from "@palm/web";
import { hasAppCookie, isAppOnlyPath, isPublicPagePath, serveAppFile, serviceWorker, shellResponse, webManifest, withApp } from "./app-shell.ts";
import { avatarResponse, headerResponse, identiconResponse } from "./assets.ts";
import { servePublic, serveUpload } from "./public-cache.ts";
import { retryDelay } from "./retry.ts";
import { VERSION } from "./version.ts";
import { buildSuffix } from "@palm/web-app";

export { ConfigError, defineConfig } from "@palm/core";
export type { ApiKind, DomainConfig, InstanceConfig, PalmBindings, PalmConfig, Surface } from "@palm/core";
export { VERSION };
/**
 * The version this build runs as: palm's release, or between releases (staging,
 * built from main) that release and how far past it, "0.29.0-7-abcdef1".
 */
export const RUNNING_VERSION = `${VERSION}${buildSuffix}`;
/** The Durable Object for Mastodon streaming: a deployment exports it from its entry point. */
export { PalmStreaming } from "@palm/adapter-mastodon";

/**
 * The bindings a deployment gives the Worker: a D1 database bound as `DB`,
 * and optionally an R2 bucket as `MEDIA` and a Queue as `QUEUE`.
 */
export interface PalmEnv extends PalmBindings {}

/** A config, or a function that builds one from the Worker's bindings. */
export type ConfigSource<Env extends PalmEnv = PalmEnv> = PalmConfig | ((env: Env) => PalmConfig);

/**
 * Builds the Worker for one deployment. A deployment repo's entry point is:
 *
 * ```ts
 * import { createPalm } from "@jason-s13r/palm-worker";
 * import config from "../palm.config.ts";
 * export default createPalm(config);
 * ```
 */
export function createPalm<Env extends PalmEnv = PalmEnv>(source: ConfigSource<Env>): ExportedHandler<Env> {
  // A static config is checked once, when the module loads, so a bad config
  // fails the deploy rather than the first request.
  let config: PalmConfig | undefined = typeof source === "function" ? undefined : defineConfig(source);

  const configFor = (env: Env) => (config ??= defineConfig((source as (env: Env) => PalmConfig)(env)));

  return {
    fetch(request, env, ctx) {
      return contextScope(() => handle(configFor(env), request, env, ctx));
    },
    // The same Worker consumes its queue: deliveries and received activities.
    async queue(batch, env, ctx) {
      await contextScope(() => consume(configFor(env), batch as MessageBatch<QueueBody>, env, ctx));
    },
    // The cron runs every 10 minutes: scheduled posts go out when due, and
    // through the 03:00 UTC hour old remote posts are pruned.
    scheduled(controller, env, ctx) {
      return contextScope(() => scheduled(configFor(env), controller, env, ctx));
    },
  };
}

/** The cron run: due scheduled posts, moves, deletions, follow imports, and the daily prune. */
async function scheduled(config: PalmConfig, controller: ScheduledController, env: PalmEnv, ctx: Pick<ExecutionContext, "waitUntil">): Promise<void> {
  await migrate(env.DB);
  const contextFor = (domain: string) => {
    const found = config.domains.find((d) => d.domain === domain) ?? (domain === "" ? config.domains[0] : undefined);
    return found ? requestContext(config, found, found.domain, env, ctx) : null;
  };
  const published = await publishDueStatuses(contextFor);
  if (published) console.log(JSON.stringify({ palm: "scheduled_published", posts: published }));
  // Moves and deletions set from the CLI (or not yet sent) go out here.
  const [moves, deletes] = await Promise.all([pendingMoves(env.DB), pendingDeletes(env.DB)]);
  for (const [kind, ids] of [["moved", moves], ["account_deleted", deletes]] as const) {
    for (const accountId of ids) {
      const domain = await domainOf(env.DB, accountId);
      contextFor(domain ?? "")?.activities.enqueue({ kind, accountId });
    }
  }
  // Follows brought from another server go out a few at a time, one queue job
  // each: every one is a lookup on another server, and a big import would use
  // up the day's queue operations at once (about 2,000 a day at this rate).
  for (const claimed of await claimFollowImports(env.DB, IMPORTS_PER_RUN)) {
    const domain = await domainOf(env.DB, claimed.accountId);
    contextFor(domain ?? "")?.activities.enqueue({ kind: "import_follow", importId: claimed.id });
  }
  // Stories past their day, and their uploads.
  const ended = await removeEndedStories(env.DB);
  for (const id of ended.mediaIds) {
    const media = await mediaById(env.DB, id);
    if (media) await deleteMedia(env.DB, env.MEDIA, media);
  }
  if (ended.removed) console.log(JSON.stringify({ palm: "stories_ended", stories: ended.removed }));
  // PeerTube video: Stream's renditions as they finish, and abandoned uploads.
  const first = contextFor("");
  if (first) await queueAttachmentTranscodes(first).catch((error: unknown) => console.warn(JSON.stringify({ palm: "attachment_transcodes_failed", error: String(error) })));
  if (first) await backfillRunnerJobs(first).catch((error: unknown) => console.warn(JSON.stringify({ palm: "runner_backfill_failed", error: String(error) })));
  if (first) await videoMaintenance(first).catch((error: unknown) => console.warn(JSON.stringify({ palm: "video_maintenance_failed", error: String(error) })));
  // Every run in the 03:00 UTC hour prunes: a few batches each keeps every run
  // short, and six runs clear up to 3,000 posts a night.
  const at = new Date(controller.scheduledTime);
  if (at.getUTCHours() !== 3) return;
  let removed = 0;
  for (let i = 0; i < 5; i++) {
    const n = await prune(env.DB);
    removed += n;
    if (n === 0) break;
  }
  // Chat messages of groups hosted elsewhere, which their hosts keep: 90 days here.
  const chat = await pruneRemoteChat(env.DB, CHAT_COPY_DAYS, 1000);
  if (removed || chat) console.log(JSON.stringify({ palm: "pruned", posts: removed, chat_messages: chat }));
}

/** How long a copy of a group elsewhere keeps its messages (pinned ones stay). */
const CHAT_COPY_DAYS = 90;

/** Follow imports sent per cron run: 720 a day. */
const IMPORTS_PER_RUN = 5;

/** Builds the context palm's code runs with, for a request or a queued job. */
function requestContext(
  config: PalmConfig,
  domain: DomainConfig,
  host: string,
  env: PalmEnv,
  executionCtx: Pick<ExecutionContext, "waitUntil">,
): RequestContext {
  const ctx = {
    config,
    domain,
    host,
    bindings: env,
    version: RUNNING_VERSION,
    waitUntil: (promise: Promise<unknown>) => executionCtx.waitUntil(promise),
  } as RequestContext;
  // The sink delivers with the finished context, so it's attached after.
  ctx.activities = activitySink(ctx);
  // Push and streaming hooks find it from here.
  enterContext(ctx);
  return ctx;
}

/**
 * Runs a batch from palm's queue, one message at a time. A message that
 * throws is retried by the queue (see retryDelay); Fedify's own messages
 * retry themselves.
 */
export async function consume(
  config: PalmConfig,
  batch: MessageBatch<QueueBody>,
  env: PalmEnv,
  executionCtx: Pick<ExecutionContext, "waitUntil">,
): Promise<void> {
  await migrate(env.DB);
  const contextFor = (host: string) => {
    const domain = config.domains.find((d) => d.domain === normaliseHost(host));
    return domain ? requestContext(config, domain, domain.domain, env, executionCtx) : null;
  };
  for (const message of batch.messages) {
    try {
      await processQueueMessage(message.body, contextFor);
      message.ack();
    } catch (error) {
      const delay = retryDelay(message.body, message.attempts, error);
      console.error(JSON.stringify({ palm: "queue_failed", body: message.body.palm, attempts: message.attempts, retrying: delay !== null, error: String(error) }));
      if (delay === null) message.ack();
      else message.retry({ delaySeconds: delay });
    }
  }
}

/** Routes one request by its host, then by its path. */
export async function handle(
  config: PalmConfig,
  request: Request,
  env: PalmEnv,
  executionCtx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const url = new URL(request.url);
  if (!NODEINFO_PATH.test(url.pathname)) return handleRequest(config, request, env, executionCtx);
  // Nodeinfo is read by web apps too (Voyager at vger.app, Blorp), from
  // their own origins, so it answers any origin.
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: NODEINFO_CORS });
  // Mbin's nodeinfo path, which Interstellar reads to tell Mbin, Lemmy and
  // PieFed apart: the same document as /nodeinfo/2.1.
  const asked = url.pathname === "/nodeinfo/2.0.json" ? new Request(new URL("/nodeinfo/2.1", url), request) : request;
  const response = await handleRequest(config, asked, env, executionCtx);
  const open = new Response(response.body, response);
  for (const [name, value] of Object.entries(NODEINFO_CORS)) open.headers.set(name, value);
  return open;
}

const NODEINFO_PATH = /^\/(\.well-known\/nodeinfo|nodeinfo\/2\.[01](\.json)?)$/;
const NODEINFO_CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "Content-Type", "access-control-max-age": "86400" };

async function handleRequest(
  config: PalmConfig,
  request: Request,
  env: PalmEnv,
  executionCtx: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const url = new URL(request.url);
  const surface = resolveSurface(config, url.host);

  // Answered on any host, including workers.dev, so a fresh deploy can be
  // checked before its routes exist.
  if (url.pathname === "/_palm/version") {
    return json({
      software: "palm",
      version: RUNNING_VERSION,
      surface: surface?.kind ?? null,
      domain: surface?.domain.domain ?? null,
    });
  }
  if (url.pathname === "/palm/avatar.png") return avatarResponse();
  const identicon = /^\/palm\/avatar\/([0-9a-f]{8})\.png$/.exec(url.pathname);
  if (identicon) return identiconResponse(identicon[1]!);
  if (url.pathname === "/palm/header.png") return headerResponse();
  if (url.pathname === "/favicon.ico") return avatarResponse();
  if (url.pathname === "/robots.txt") return robotsResponse();
  // The web app's built files, from memory.
  if (url.pathname.startsWith("/_palm/app/")) return serveAppFile(url.pathname) ?? json({ error: "not_found" }, 404);
  // The web app's service worker (push notifications), at the root so it covers every page.
  if (url.pathname === "/sw.js") return serviceWorker() ?? json({ error: "not_found" }, 404);
  if (url.pathname === "/manifest.webmanifest") return webManifest(config, surface?.domain.domain ?? url.host);

  if (!surface) {
    return json({ error: "unknown_host" }, 421);
  }

  const served = surface;
  // Nodeinfo's links, answered before any database or Fedify work: crawlers
  // ask for them often. Pixelfed servers are pointed at the Pixelfed nodeinfo,
  // so they send stories; everyone else at /nodeinfo/2.1, which says palm (or
  // Lemmy, to Lemmy apps). Who sees what: PRESENTATIONS in @palm/core.
  if (surface.kind === "federation" && url.pathname === "/.well-known/nodeinfo" && request.method === "GET") {
    return nodeinfoLinks(surface.domain.domain, presentationFor(request.headers) === "pixelfed");
  }
  // host-meta, which older software reads to find WebFinger.
  if (surface.kind === "federation" && /^\/\.well-known\/host-meta(\.json)?$/.test(url.pathname) && request.method === "GET") {
    return hostMeta(surface.domain.domain, url.pathname.endsWith(".json"));
  }
  // Uploads come from cache when they can, before any database work.
  if (url.pathname.startsWith("/pictrs/image/") && !url.pathname.startsWith("/pictrs/image/delete/")) {
    return serveUpload(request, url, surface.domain.domain, (p) => executionCtx.waitUntil(p), () => routeRequest());
  }
  return routeRequest();

  async function routeRequest(): Promise<Response> {
    // Everything past here touches the database; bring it up to this release's
    // schema first (a no-op after the first request in each isolate).
    await migrate(env.DB);

    const ctx = requestContext(config, served.domain, normaliseHost(url.host), env, executionCtx);
    if (url.pathname === "/proxy/media") return proxyMedia(request, ctx);

    switch (served.kind) {
      case "lemmy":
        return handleLemmy(request, ctx);
      case "mastodon":
        return handleMastodon(request, ctx);
      case "federation":
        // Both client APIs answer on the bare domain as well as their own hosts.
        // Apps show the handle with the host they signed in to (Voyager and the
        // Mastodon app both do), so signing in with the bare domain gives
        // @name@domain. Their paths don't overlap: Lemmy's API is /api/v3,
        // Mastodon's /api/v1 and /api/v2 (and Pixelfed's extras). Discovery (WebFinger, nodeinfo) stays
        // with federation.
        // Uploaded images live where Lemmy keeps them, for both kinds of app.
        if (url.pathname.startsWith("/api/v3/") || url.pathname.startsWith("/pictrs/")) return handleLemmy(request, ctx);
        // palm's own API, for what no app's API covers (vouches).
        if (isPalmApiPath(url.pathname)) return handlePalmApi(request, ctx);
        // Incoming webhooks for chat channels, in Discord's format.
        if (isChatWebhookPath(url.pathname)) return handleChatWebhook(request, ctx);
        // Chat servers' Groups, their inboxes (and copies' of servers elsewhere),
        // messages and invite previews. Browsers on these get the web app.
        if (isChatPath(url.pathname)) {
          const chat = await serveChat(request, ctx);
          if (chat) return chat;
        }
        // PeerTube's API shares /api/v1 with Mastodon's without overlapping
        // (its sections, and accounts by name rather than number).
        if (isPeerTubePath(url.pathname) || isPeerTubeLink(url.pathname)) return handlePeerTube(request, ctx);
        if (isMastodonPath(url.pathname)) return handleMastodon(request, ctx);
        // PeerTube's remote runners hear about new jobs over socket.io.
        if (url.pathname === "/socket.io/") return runnerSocket(request, ctx);
        // The web app, for its own pages, and for the public ones once the
        // browser is signed in to it (it keeps its token itself; the cookie only
        // says to send the app).
        if (wantsHtml(request) && (isAppOnlyPath(url.pathname) || (isPublicPagePath(url.pathname) && hasAppCookie(request)))) {
          return shellResponse(ctx);
        }
        // A local PeerTube video, fetched by another server: PeerTube's shape.
        if (LOCAL_POST_PATH.test(url.pathname)) {
          const video = await serveVideoObject(request, ctx);
          if (video) return video;
        }
        // A story, fetched by a server holding its token (Pixelfed's bearcap).
        if (url.pathname.startsWith("/stories/")) {
          const story = await serveStory(request, ctx);
          if (story) return story;
        }
        // Actors, collections, WebFinger and nodeinfo come from cache when they can.
        return servePublic(request, ctx, () => handleFederation(request, ctx, (req) => federationFallback(config, req, new URL(req.url), ctx)));
    }
  }
}

/** PeerTube's watch links (/w/{shortUUID}, /videos/watch/{uuid}), as its apps share them. */
const isPeerTubeLink = (path: string) => /^\/(w\/[^/]+|videos\/watch\/[^/]+|videos\/embed\/[^/]+|client\/locales\/[^/]+\/server\.json|static\/streaming-playlists\/hls\/[^/]+\/master\.m3u8)$/.test(path);

/** Paths the Mastodon API owns on the bare domain. */
function isMastodonPath(path: string): boolean {
  return (
    path.startsWith("/api/v1/") ||
    path.startsWith("/api/v2/") ||
    // Pixelfed's apps: its extra API versions, and its own nodeinfo path.
    path.startsWith("/api/v1.1/") ||
    path.startsWith("/api/v1.2/") ||
    path.startsWith("/api/v2.1/") ||
    path.startsWith("/api/pixelfed/") ||
    path === "/api/nodeinfo/2.0.json" ||
    path.startsWith("/oauth/") ||
    path === "/.well-known/oauth-authorization-server"
  );
}

async function federationFallback(config: PalmConfig, request: Request, url: URL, ctx: RequestContext): Promise<Response> {
  // What Fedify doesn't serve: palm's own pages for profiles, posts and
  // communities (and the URLs other servers link to them by)...
  if (wantsHtml(request) || /^\/(@|post\/|comment\/)/.test(url.pathname)) {
    const page = await handleWeb(request, ctx);
    // Browsers get the web app on top of the plain page.
    if (page) return wantsHtml(request) ? withApp(page) : page;
  }
  // ...then browsers go where the old redirect rule sent them, keeping the
  // path; everything else gets a 404.
  if (config.browserRedirect && wantsHtml(request)) {
    return Response.redirect(new URL(url.pathname + url.search, config.browserRedirect).toString(), 302);
  }
  return json({ error: "not_found" }, 404);
}

const PROXY_MAX_BYTES = 40 * 1024 * 1024;
const PROXY_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Other servers' pictures and video, fetched once and kept in Cloudflare's
 * cache, so they load fast and outlast a slow or vanished server for a while.
 * Only media from servers palm knows is fetched (so this isn't an open proxy
 * for anyone's URLs); anything else is a redirect to the original.
 */
async function proxyMedia(request: Request, ctx: RequestContext): Promise<Response> {
  const target = new URL(request.url).searchParams.get("url") ?? "";
  let source: URL;
  try {
    source = new URL(target);
  } catch {
    return json({ error: "bad_url" }, 400);
  }
  if (source.protocol !== "https:" && source.protocol !== "http:") return json({ error: "bad_url" }, 400);
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`https://${ctx.domain.domain}/proxy/media?url=${encodeURIComponent(source.href)}`);
  const range = request.headers.get("range");
  const cached = await cache.match(range ? new Request(key, { headers: { range } }) : key);
  if (cached) return cached;
  // The media's host or a domain above it (media.example.com for example.com),
  // looked up by the domain indexes rather than matched against every row.
  const labels = source.hostname.toLowerCase().split(".");
  const domains = labels.slice(0, -1).map((_, i) => labels.slice(i).join("."));
  if (source.port || !domains.length) domains.unshift(source.host.toLowerCase());
  const marks = domains.map((_, i) => `?${i + 1}`).join(", ");
  const known = await ctx.bindings.DB.prepare(
    `SELECT 1 FROM accounts WHERE domain IN (${marks}) AND ap_id IS NOT NULL
     UNION ALL SELECT 1 FROM communities WHERE domain IN (${marks}) AND ap_id IS NOT NULL LIMIT 1`,
  )
    .bind(...domains)
    .first();
  if (!known) return Response.redirect(source.href, 302);
  const upstream = await fetch(source.href, { headers: { "user-agent": "palm (+https://github.com/jason-s13r/palm; media)" }, redirect: "follow" }).catch(() => null);
  const type = upstream?.headers.get("content-type") ?? "";
  const size = Number(upstream?.headers.get("content-length") ?? 0);
  if (!upstream?.ok || !/^(image|video|audio)\//.test(type) || type.includes("svg") || size > PROXY_MAX_BYTES) {
    await upstream?.body?.cancel().catch(() => undefined);
    return Response.redirect(source.href, 302);
  }
  const response = new Response(upstream.body, {
    headers: {
      "content-type": type,
      ...(size ? { "content-length": String(size) } : {}),
      "cache-control": `public, max-age=${PROXY_TTL_SECONDS}`,
      "content-security-policy": "default-src 'none'",
      "x-content-type-options": "nosniff",
    },
  });
  ctx.waitUntil(cache.put(key, response.clone()).catch(() => undefined));
  return response;
}

/** /.well-known/host-meta (XRD) or host-meta.json (JRD), pointing at WebFinger. */
function hostMeta(domain: string, jrd: boolean): Response {
  const template = `https://${domain}/.well-known/webfinger?resource={uri}`;
  const headers = { "access-control-allow-origin": "*", "cache-control": "public, max-age=86400" };
  if (jrd) return Response.json({ links: [{ rel: "lrdd", template }] }, { headers });
  const xrd = `<?xml version="1.0" encoding="UTF-8"?>\n<XRD xmlns="http://docs.oasis-open.org/ns/xri/xrd-1.0">\n  <Link rel="lrdd" template="${template}"/>\n</XRD>\n`;
  return new Response(xrd, { headers: { ...headers, "content-type": "application/xrd+xml; charset=utf-8" } });
}

/** /.well-known/nodeinfo, as Fedify answers it (or Pixelfed's, for Pixelfed servers). */
function nodeinfoLinks(domain: string, pixelfed: boolean): Response {
  const link = pixelfed
    ? { rel: "http://nodeinfo.diaspora.software/ns/schema/2.0", href: `https://${domain}/api/nodeinfo/2.0.json` }
    : {
        rel: "http://nodeinfo.diaspora.software/ns/schema/2.1",
        href: `https://${domain}/nodeinfo/2.1`,
        type: 'application/json; profile="http://nodeinfo.diaspora.software/ns/schema/2.1#"',
      };
  return new Response(JSON.stringify({ links: [link] }), {
    headers: { "content-type": pixelfed ? "application/json; charset=utf-8" : "application/jrd+json" },
  });
}

/** Crawlers may read the web pages; the APIs and sign-in aren't for them. */
function robotsResponse(): Response {
  return new Response("User-agent: *\nDisallow: /api/\nDisallow: /oauth/\nDisallow: /pictrs/\nAllow: /\n", {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function wantsHtml(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html") && !accept.includes("activity+json") && !accept.includes("ld+json");
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
