import type { RequestContext } from "@palm/core";
import { accountById, addVouch, humanUrl, MAX_VOUCHES, removeVouch, tokenGrant, vouchesOf, type Account } from "@palm/db";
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

app.notFound((c) => c.json({ error: "Record not found" }, 404));

export const isPalmApiPath = (path: string) => path.startsWith("/api/palm/");

export function handlePalmApi(request: Request, ctx: RequestContext): Promise<Response> | Response {
  return app.fetch(request, ctx);
}
