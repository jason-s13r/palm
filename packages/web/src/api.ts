import { hashPassword } from "@palm/auth";
import { LOCAL_NAME, type RequestContext } from "@palm/core";
import { appByClientId, createToken, openInvite, redeemInvite, accountById, addVouch, cachedServers, clearServerCache, busiestServers, covers, followedServers, humanDocs, knownSoftware, rememberSoftware, humanUrl, localVouches, MAX_VOUCHES, removeVouch, storeHumanDoc, tokenGrant, vouchersOf, vouchesOf, type Account } from "@palm/db";
import { Hono, type Context } from "hono";
import { adminApi } from "./admin.ts";
import { chatApi } from "./chat.ts";

/**
 * palm's own API, /api/palm/v1, for what no app's API covers. Signed in with
 * the same OAuth tokens as palm's Mastodon API (the web app's, or any app's).
 *
 * Vouches: the sites a person vouches for as written by a human, published in
 * their human.json at /@name/human.json.
 *   GET    /api/palm/v1/vouches            → { human_json, vouches: [{ url, vouched_at }] }
 *   POST   /api/palm/v1/vouches  { url }    → the vouch
 *   DELETE /api/palm/v1/vouches?url=…       → 204
 *
 * Humans: how far each address is from the signed-in person along vouches.
 *   GET    /api/palm/v1/humans?url=…&url=…  → { humans: { [url]: { hops, via } | null }, partial }
 *   GET    /api/palm/v1/humans/vouches?url=… → { url, vouches: [url] | null, vouched_by: [url] }
 * hops 0 is the person themselves, 1 someone they vouch for, 2 someone vouched
 * for by someone they vouch for, and so on to MAX_HOPS. via is the first-hop
 * vouch the chain goes through.
 *
 * Servers: where to read further than this server, for feeds that reach
 * other servers' own public timelines.
 *   GET    /api/palm/v1/servers?scope=following|seen  → { servers: [{ domain, software, apis }] }
 *   GET    /api/palm/v1/servers?domain=example.org
 * apis says which client APIs a server answers (mastodon, lemmy, peertube).
 *   GET    /api/palm/v1/remote?url=…   another server's public timeline, for
 *          browsers its CORS rules keep out; read-only, a few paths only.
 *
 * Admins: what palm has cached about other servers, and clearing it.
 *   GET    /api/palm/v1/admin/cache            → { servers: [{ host, counts, total, missingKeys }] }
 *   DELETE /api/palm/v1/admin/cache?host=…      → { cleared }   (no host: every server)
 */

type Env = { Bindings: RequestContext; Variables: { account: Account; scopes: string[] } };

/** Paths anyone may read without signing in: vouches are public in human.json anyway. */
const PUBLIC = new Set(["/api/palm/v1/humans/vouches"]);
type C = Context<Env>;

const app = new Hono<Env>().basePath("/api/palm/v1");

const error = (c: C, status: 400 | 401 | 403 | 404 | 422, message: string) => c.json({ error: message }, status);
const can = (scopes: string[], scope: "read" | "write") => scopes.some((s) => s === scope || s.startsWith(`${scope}:`));

app.use("*", async (c, next) => {
  const token = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  // Signed out, a public path still answers, from what palm already knows.
  if (!token && c.req.method === "GET" && PUBLIC.has(c.req.path)) return next();
  // Signing up with an invite needs no account yet.
  if (!token && c.req.path.startsWith("/api/palm/v1/join")) return next();
  const grant = token ? await tokenGrant(c.env.bindings.DB, token) : null;
  if (!grant || grant.accountId === null || grant.scopes === "peertube-refresh") return error(c, 401, "The access token is invalid");
  const account = await accountById(c.env.bindings.DB, grant.accountId);
  if (!account || account.apId || account.banned) return error(c, 401, "The access token is invalid");
  const scopes = grant.scopes.split(" ");
  if (!can(scopes, c.req.method === "GET" ? "read" : "write")) return error(c, 403, "This action is outside the authorized scopes");
  c.set("account", account);
  c.set("scopes", scopes);
  await next();
});

// Sign-up with an invite link (/join/{code} in the web app):
//   GET  /join/:code   whether the invite can still be used
//   POST /join         { code, username, password, client_id } → { access_token } for the browser's own app
app.get("/join/:code", async (c) => {
  if (c.env.config.registration !== "invite") return c.json({ open: false, reason: "closed" });
  const invite = await openInvite(c.env.bindings.DB, c.env.domain.domain, c.req.param("code"));
  return c.json(invite ? { open: true, domain: c.env.domain.domain } : { open: false, reason: "used" });
});

app.post("/join", async (c) => {
  if (c.env.config.registration !== "invite") return error(c, 403, "Sign-ups are closed here");
  const p = (await c.req.json<Record<string, unknown>>().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const username = str(p.username).trim();
  const password = str(p.password);
  if (!LOCAL_NAME.test(username)) return error(c, 422, "Names are up to 20 lowercase letters, numbers and underscores");
  if (password.length < 10) return error(c, 422, "The password needs at least 10 characters");
  const db = c.env.bindings.DB;
  const client = await appByClientId(db, str(p.client_id));
  if (!client) return error(c, 422, "Unknown app");
  const invite = await openInvite(db, c.env.domain.domain, str(p.code));
  if (!invite) return error(c, 404, "That invite has been used or withdrawn");
  const created = await redeemInvite(db, invite, { domain: c.env.domain.domain, username, passwordHash: await hashPassword(password) });
  if (!created) return error(c, 422, "That name is taken");
  console.log(JSON.stringify({ palm: "joined", username }));
  const scopes = "read write follow push";
  const { token, createdAt } = await createToken(db, { appId: client.id, accountId: created.id, scopes });
  return c.json({ access_token: token, token_type: "Bearer", scope: scopes, created_at: createdAt });
});

// Chat servers, their channels and messages (chat.ts).
app.route("/chat", chatApi);

// The admin CLI's commands, for admins in the web app (admin.ts).
app.route("/admin", adminApi);

// --- admins: the cache of other servers ------------------------------------------------

const isAdmin = (account: Account) => account.role === "admin";

app.get("/admin/cache", async (c) => {
  if (!isAdmin(c.get("account"))) return error(c, 403, "Admins only");
  return c.json({ servers: await cachedServers(c.env.bindings.DB) });
});

app.delete("/admin/cache", async (c) => {
  if (!isAdmin(c.get("account"))) return error(c, 403, "Admins only");
  const host = c.req.query("host")?.trim().toLowerCase() || null;
  if (host && !/^[a-z0-9.-]+(:\d+)?$/.test(host)) return error(c, 422, "That isn't a server's name");
  const cleared = await clearServerCache(c.env.bindings.DB, host);
  console.log(JSON.stringify({ palm: "cache_cleared", host, cleared, by: c.get("account").username }));
  return c.json({ cleared });
});

app.get("/vouches", async (c) => {
  const account = c.get("account");
  const vouches = await vouchesOf(c.env.bindings.DB, account.id);
  return c.json({
    human_json: `https://${c.env.domain.domain}/@${account.username}/human.json`,
    url: `https://${c.env.domain.domain}/@${account.username}`,
    max: MAX_VOUCHES,
    vouches: vouches.map((v) => ({ url: v.url, vouched_at: v.vouchedAt })),
  });
});

app.post("/vouches", async (c) => {
  const body = await c.req.json<{ url?: unknown }>().catch(() => ({}) as { url?: unknown });
  const url = typeof body.url === "string" ? humanUrl(body.url) : null;
  if (!url) return error(c, 422, "url must be an http or https address");
  const account = c.get("account");
  if (url === `https://${c.env.domain.domain}/@${account.username}`) return error(c, 422, "You can't vouch for yourself");
  if (!(await addVouch(c.env.bindings.DB, account.id, url))) return error(c, 422, `You can vouch for up to ${MAX_VOUCHES} sites`);
  const vouch = (await vouchesOf(c.env.bindings.DB, account.id)).find((v) => v.url === url)!;
  return c.json({ url: vouch.url, vouched_at: vouch.vouchedAt });
});

app.delete("/vouches", async (c) => {
  const url = humanUrl(c.req.query("url") ?? "");
  if (!url) return error(c, 422, "url must be an http or https address");
  await removeVouch(c.env.bindings.DB, c.get("account").id, url);
  return c.body(null, 204);
});

const MAX_HOPS = 5;
const MAX_TARGETS = 50;
/** Other sites' human.json read per request; the rest wait for the next one. */
const FETCH_BUDGET = 6;
const FRESH = 24 * 3600;
const RETRY = 3600;
const MAX_DOC = 1_000_000;

/**
 * One person's or site's vouches both ways: who they vouch for (their
 * human.json, read now if palm hasn't lately) and who palm knows vouches for
 * them (its own people, and the human.json files it has read).
 */
app.get("/humans/vouches", async (c) => {
  const url = humanUrl(c.req.query("url") ?? "");
  if (!url) return error(c, 422, "url must be a web address");
  const db = c.env.bindings.DB;
  const domain = c.env.domain.domain;
  let vouches: string[] | null;
  const own = await localVouches(db, domain, [url]);
  if (own.has(url)) vouches = own.get(url)!;
  else if (new URL(url).host === domain) vouches = null;
  else {
    const doc = (await humanDocs(db, [url])).get(url);
    const now = Math.floor(Date.now() / 1000);
    // Only someone signed in makes palm read another site; anyone else gets what it has.
    if (!c.get("account")) vouches = doc?.vouches ?? null;
    else if (doc && now - doc.fetchedAt <= (doc.vouches ? FRESH : RETRY)) vouches = doc.vouches;
    else {
      vouches = await readHumanJson(url, `palm/${c.env.version} (+https://${domain})`, await palmProfile(db, url)).catch(() => null);
      await storeHumanDoc(db, url, vouches);
    }
  }
  const vouchedBy = await vouchersOf(db, domain, url);
  return c.json({ url, vouches, vouched_by: vouchedBy }, 200, { "cache-control": "private, max-age=60" });
});

app.get("/humans", async (c) => {
  const account = c.get("account");
  const domain = c.env.domain.domain;
  const asked = [...new Set(c.req.queries("url") ?? [])].slice(0, MAX_TARGETS);
  // Apps name people by their actor ID (Lemmy's actor_id), but vouches name
  // profile pages: an actor palm knows stands for its profile.
  const profiles = await profileUrls(c, asked);
  const targets = asked.map((u) => [u, humanUrl(profiles.get(u) ?? u)] as const);
  const me = `https://${domain}/@${account.username}`;
  const result: Record<string, { hops: number; via: string | null } | null> = {};
  const open = new Map<string, string>();
  for (const [raw, url] of targets) {
    if (!url) result[raw] = null;
    else if (covers(me, url)) result[raw] = { hops: 0, via: null };
    else open.set(raw, url);
  }

  let partial = false;
  let budget = FETCH_BUDGET;
  // Breadth first: each level is the sites vouched for by the level before.
  const seen = new Set<string>([me]);
  let level: { site: string; via: string | null }[] = [{ site: me, via: null }];
  for (let hops = 1; hops <= MAX_HOPS && open.size && level.length; hops++) {
    const edges = await vouchesFrom(c, level.map((l) => l.site), () => (budget > 0 ? (budget--, true) : ((partial = true), false)));
    const next: { site: string; via: string | null }[] = [];
    for (const { site, via } of level) {
      for (const vouched of edges.get(site) ?? []) {
        const firstHop = via ?? vouched;
        for (const [raw, url] of open) {
          if (covers(vouched, url)) {
            result[raw] = { hops, via: firstHop };
            open.delete(raw);
          }
        }
        if (!seen.has(vouched)) {
          seen.add(vouched);
          next.push({ site: vouched, via: firstHop });
        }
      }
    }
    level = next;
  }
  for (const raw of open.keys()) result[raw] = null;
  return c.json({ humans: result, partial }, 200, { "cache-control": "private, max-age=60" });
});

/** Actor IDs among `urls`, mapped to their profile pages: this server's people by name, others' as palm stored them. */
async function profileUrls(c: C, urls: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const local = `https://${c.env.domain.domain}/users/`;
  const remote: string[] = [];
  for (const u of urls) {
    if (u.startsWith(local) && /^[a-z0-9_]+$/i.test(u.slice(local.length))) out.set(u, `https://${c.env.domain.domain}/@${u.slice(local.length)}`);
    else if (/^https:\/\//.test(u)) remote.push(u);
  }
  if (remote.length) {
    const { results } = await c.env.bindings.DB.prepare(
      `SELECT ap_id, profile_url FROM accounts WHERE ap_id IN (${remote.map(() => "?").join(",")}) AND profile_url IS NOT NULL`,
    )
      .bind(...remote)
      .all<{ ap_id: string; profile_url: string }>()
      .catch(() => ({ results: [] as { ap_id: string; profile_url: string }[] }));
    for (const r of results) if (r.profile_url !== r.ap_id) out.set(r.ap_id, r.profile_url);
  }
  return out;
}

/**
 * The vouches of each site: palm's own people from the database, anyone
 * else's from their human.json, read again once a day (an hour after a
 * failure) while the request's budget lasts.
 */
async function vouchesFrom(c: C, sites: string[], spend: () => boolean): Promise<Map<string, string[]>> {
  const db = c.env.bindings.DB;
  const out = await localVouches(db, c.env.domain.domain, sites);
  const remote = sites.filter((s) => !out.has(s) && new URL(s).host !== c.env.domain.domain);
  const docs = await humanDocs(db, remote);
  const now = Math.floor(Date.now() / 1000);
  const stale: string[] = [];
  for (const site of remote) {
    const doc = docs.get(site);
    if (doc) out.set(site, doc.vouches ?? []);
    if (!doc || now - doc.fetchedAt > (doc.vouches ? FRESH : RETRY)) stale.push(site);
  }
  await Promise.all(
    stale.filter(() => spend()).map(async (site) => {
      const vouches = await readHumanJson(site, `palm/${c.env.version} (+https://${c.env.domain.domain})`, await palmProfile(db, site)).catch(() => null);
      await storeHumanDoc(db, site, vouches);
      out.set(site, vouches ?? []);
    }),
  );
  return out;
}

async function readCapped(response: Response, max = MAX_DOC): Promise<string | null> {
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > max) return null;
  const text = await response.text();
  return text.length > max ? null : text;
}

/**
 * A person's profile on another palm server, from what palm already knows of
 * that server's software: their human.json sits at a known place, so it's
 * read straight off without fetching the page first.
 */
async function palmProfile(db: D1Database, site: string): Promise<string | null> {
  const url = new URL(site);
  if (!/^\/@[^/@]+\/?$/.test(url.pathname)) return null;
  const sw = await knownSoftware(db, url.host).catch(() => null);
  const isPalm = sw?.software === "palm" || (sw?.version ?? "").includes("+palm.");
  return isPalm ? `${url.origin}${url.pathname.replace(/\/$/, "")}/human.json` : null;
}

/** Finds a site's human.json from the link on its page, as verifiers do, and returns its vouches. */
async function readHumanJson(site: string, userAgent: string, direct: string | null = null): Promise<string[] | null> {
  const headers = { "user-agent": userAgent };
  if (direct) {
    const found = await readVouches(site, direct, headers).catch(() => null);
    if (found) return found;
  }
  const page = await readCapped(await fetch(site, { headers: { ...headers, accept: "text/html" }, signal: AbortSignal.timeout(4000) }));
  if (!page) return null;
  const tag = /<link\b[^>]*\brel=["']?human-json["']?[^>]*>/i.exec(page)?.[0];
  const href = tag && /\bhref=["']?([^"'\s>]+)/i.exec(tag)?.[1];
  if (!href) return null;
  return readVouches(site, new URL(href.replace(/&amp;/g, "&"), site).href, headers);
}

/** A human.json's vouches, if the file claims the site it was found for. */
async function readVouches(site: string, file: string, headers: Record<string, string>): Promise<string[] | null> {
  const doc = await readCapped(await fetch(file, { headers: { ...headers, accept: "application/json" }, signal: AbortSignal.timeout(4000) }));
  if (!doc) return null;
  const body = JSON.parse(doc) as { version?: unknown; url?: unknown; vouches?: unknown };
  const claimed = typeof body.url === "string" ? humanUrl(body.url) : null;
  // The file has to claim the site it was found on.
  if (typeof body.version !== "string" || !claimed || !covers(claimed, site)) return null;
  const vouches = Array.isArray(body.vouches) ? body.vouches : [];
  return vouches
    .map((v) => (v && typeof v === "object" && typeof (v as { url?: unknown }).url === "string" ? humanUrl((v as { url: string }).url) : null))
    .filter((u): u is string => !!u)
    .slice(0, MAX_VOUCHES);
}

// --- other servers ------------------------------------------------------------

/** Which client APIs a server's software answers, by its nodeinfo name. */
function apisOf(software: string | null, version: string | null): string[] {
  if (!software) return [];
  if (software === "palm" || (version ?? "").includes("+palm.")) return ["mastodon", "lemmy", "peertube"];
  if (["mastodon", "hometown", "glitchcafe", "pixelfed", "akkoma", "pleroma", "gotosocial", "iceshrimp", "sharkey", "friendica"].includes(software)) return ["mastodon"];
  if (software === "lemmy") return ["lemmy"];
  if (software === "peertube") return ["peertube"];
  return [];
}

/** A server's software from nodeinfo, kept a week (shared with the story check). */
async function softwareOf(c: C, domain: string, spend: () => boolean): Promise<{ software: string | null; version: string | null } | null> {
  const db = c.env.bindings.DB;
  const known = await knownSoftware(db, domain);
  if (known) return known;
  if (!spend()) return null;
  let unreachable = false;
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { accept: "application/json", "user-agent": userAgent(c) }, signal: AbortSignal.timeout(4000) }).catch(() => null);
    // No answer, or a server error: worth asking again next time, not remembering.
    if (!res || res.status >= 500) unreachable = true;
    return res?.ok ? ((await res.json().catch(() => null)) as Record<string, unknown> | null) : null;
  };
  const links = (await get(`https://${domain}/.well-known/nodeinfo`))?.links;
  const href = Array.isArray(links) ? links.map((l) => (l as { href?: unknown }).href).find((h): h is string => typeof h === "string") : undefined;
  const info = href ? await get(href) : null;
  if (unreachable) return null;
  const sw = info?.software as { name?: unknown; version?: unknown } | undefined;
  const found = { software: typeof sw?.name === "string" ? sw.name.toLowerCase() : null, version: typeof sw?.version === "string" ? sw.version : null };
  await rememberSoftware(db, domain, found.software, found.version);
  return found;
}

const userAgent = (c: C) => `palm/${c.env.version} (+https://${c.env.domain.domain})`;
const isDomain = (d: string) => /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,63}$/.test(d) && !/^[0-9.]+$/.test(d);
/** Busiest servers a "servers palm has seen" feed reads from. */
const SEEN_SERVERS = 12;

app.get("/servers", async (c) => {
  const db = c.env.bindings.DB;
  const one = c.req.query("domain")?.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  let domains: string[];
  if (one !== undefined) {
    if (!isDomain(one)) return error(c, 422, "That isn't a server address");
    domains = [one];
  } else if (c.req.query("scope") === "seen") domains = await busiestServers(db, SEEN_SERVERS);
  else domains = await followedServers(db, c.get("account").id);
  domains = domains.filter((d) => d !== c.env.domain.domain);
  // Nodeinfo for servers palm hasn't checked this week: a few per request.
  let budget = 8;
  const spend = () => budget-- > 0;
  const servers = await Promise.all(
    domains.map(async (domain) => {
      const sw = await softwareOf(c, domain, spend);
      return { domain, software: sw?.software ?? null, apis: apisOf(sw?.software ?? null, sw?.version ?? null), checked: sw !== null };
    }),
  );
  return c.json({ servers }, 200, { "cache-control": "private, max-age=300" });
});

/** Public, read-only timelines a browser may ask palm to fetch for it. */
const REMOTE_PATHS = /^\/api\/(v1\/timelines\/public|v1\/timelines\/tag\/[^/]{1,100}|v3\/post\/list|v3\/community\/list|v3\/search|v1\/videos|v1\/config\/about|v1\/server\/stats|v1\/instance|v1\/instances|v1\/directory|v3\/site|v1\/video-channels|v1\/accounts\/lookup|v1\/accounts\/[A-Za-z0-9]{1,40}\/(?:followers|following))$/;
const MAX_REMOTE = 2_000_000;

app.get("/remote", async (c) => {
  let url: URL;
  try {
    url = new URL(c.req.query("url") ?? "");
  } catch {
    return error(c, 422, "url must be an address");
  }
  if (url.protocol !== "https:" || url.port || url.username || !isDomain(url.hostname) || !REMOTE_PATHS.test(url.pathname)) {
    return error(c, 422, "palm only reads other servers' public timelines, directories and profiles");
  }
  const res = await fetch(url, { headers: { accept: "application/json", "user-agent": userAgent(c) }, signal: AbortSignal.timeout(6000) }).catch(() => null);
  if (!res) return c.json({ error: "The server didn't answer" }, 502);
  const text = await readCapped(res, MAX_REMOTE);
  if (text === null) return c.json({ error: `The server answered ${res.status}` }, 502);
  return c.body(text, 200, { "content-type": "application/json", "cache-control": "private, max-age=60" });
});

app.notFound((c) => c.json({ error: "Record not found" }, 404));

export const isPalmApiPath = (path: string) => path.startsWith("/api/palm/");

export function handlePalmApi(request: Request, ctx: RequestContext): Promise<Response> | Response {
  return app.fetch(request, ctx);
}
