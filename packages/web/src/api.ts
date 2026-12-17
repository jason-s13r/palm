import type { RequestContext } from "@palm/core";
import { accountById, addVouch, covers, humanDocs, humanUrl, localVouches, MAX_VOUCHES, removeVouch, storeHumanDoc, tokenGrant, vouchesOf, type Account } from "@palm/db";
import { Hono, type Context } from "hono";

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
 * hops 0 is the person themselves, 1 someone they vouch for, 2 someone vouched
 * for by someone they vouch for, and so on to MAX_HOPS. via is the first-hop
 * vouch the chain goes through.
 */

type Env = { Bindings: RequestContext; Variables: { account: Account; scopes: string[] } };
type C = Context<Env>;

const app = new Hono<Env>().basePath("/api/palm/v1");

const error = (c: C, status: 400 | 401 | 403 | 404 | 422, message: string) => c.json({ error: message }, status);
const can = (scopes: string[], scope: "read" | "write") => scopes.some((s) => s === scope || s.startsWith(`${scope}:`));

app.use("*", async (c, next) => {
  const token = /^Bearer\s+(.+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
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

app.get("/humans", async (c) => {
  const account = c.get("account");
  const domain = c.env.domain.domain;
  const targets = [...new Set(c.req.queries("url") ?? [])].slice(0, MAX_TARGETS).map((u) => [u, humanUrl(u)] as const);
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

/**
 * The vouches of each site: palm's own people from the database, anyone
 * else's from their human.json, read again once a day (an hour after a
 * failure) while the request's budget lasts.
 */
async function vouchesFrom(c: C, sites: string[], spend: () => boolean): Promise<Map<string, string[]>> {
  const db = c.env.bindings.DB;
  const out = await localVouches(db, c.env.domain.domain, sites);
  const remote = sites.filter((s) => !out.has(s) && !new URL(s).host.endsWith(c.env.domain.domain));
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
      const vouches = await readHumanJson(site, `palm/${c.env.version} (+https://${c.env.domain.domain})`).catch(() => null);
      await storeHumanDoc(db, site, vouches);
      out.set(site, vouches ?? []);
    }),
  );
  return out;
}

async function readCapped(response: Response): Promise<string | null> {
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MAX_DOC) return null;
  const text = await response.text();
  return text.length > MAX_DOC ? null : text;
}

/** Finds a site's human.json from the link on its page, as verifiers do, and returns its vouches. */
async function readHumanJson(site: string, userAgent: string): Promise<string[] | null> {
  const headers = { "user-agent": userAgent };
  const page = await readCapped(await fetch(site, { headers: { ...headers, accept: "text/html" }, signal: AbortSignal.timeout(4000) }));
  if (!page) return null;
  const tag = /<link\b[^>]*\brel=["']?human-json["']?[^>]*>/i.exec(page)?.[0];
  const href = tag && /\bhref=["']?([^"'\s>]+)/i.exec(tag)?.[1];
  if (!href) return null;
  const doc = await readCapped(await fetch(new URL(href.replace(/&amp;/g, "&"), site), { headers: { ...headers, accept: "application/json" }, signal: AbortSignal.timeout(4000) }));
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

app.notFound((c) => c.json({ error: "Record not found" }, 404));

export const isPalmApiPath = (path: string) => path.startsWith("/api/palm/");

export function handlePalmApi(request: Request, ctx: RequestContext): Promise<Response> | Response {
  return app.fetch(request, ctx);
}
