import { hashPassword } from "@palm/auth";
import { checkKeyPairs, followsIn, inviteCode, LOCAL_NAME, urls, type KeyPairJwk, type RequestContext } from "@palm/core";
import {
  accountById,
  addSpareKeys,
  countSpareKeys,
  createCommunityWithKeys,
  createInvites,
  createLocalAccount,
  deleteInvite,
  deleteLocalAccount,
  exportAccountData,
  invitesOf,
  localCommunities,
  localPeople,
  queueFollowImports,
  replaceAccountKeys,
  replaceCommunityKeys,
  setAlsoKnownAs,
  setMovedTo,
  setVideoQuota,
  videoUsage,
  runnerSummaries,
  runnerJobSummary,
  retryRunnerJob,
  backlog,
  type Account,
  type LocalPerson,
} from "@palm/db";
import { Hono, type Context } from "hono";

/**
 * The admin CLI's commands, for an instance's admins in the web app:
 *
 *   GET    /admin/people?q=&offset=              local accounts
 *   POST   /admin/people                         { username, password?, admin?, keys } → { person, password? }
 *   POST   /admin/people/:id/keys                { keys }       new signing keys
 *   PUT    /admin/people/:id/aliases             { aliases }    the accounts it moved from
 *   PUT    /admin/people/:id/move                { target }     moves its followers (null cancels a move not yet sent)
 *   PUT    /admin/people/:id/role                { role }       user or admin
 *   DELETE /admin/people/:id?keep_posts=true
 *   GET    /admin/people/:id/export
 *   POST   /admin/people/:id/import              { text, via? } follows from another server's export
 *   GET    /admin/communities                    POST { name, title?, description?, keys }
 *   POST   /admin/communities/:id/keys           { keys }
 *   GET    /admin/invites                        POST { invites: [keys...] } → { codes }; DELETE /admin/invites/:code
 *   GET    /admin/spare-keys                     POST { key_sets: [keys...] }
 *   GET    /admin/video                          video settings, storage by person, runners and their jobs
 *   PUT    /admin/people/:id/video-quota         { mb }         null: the instance's default
 *   POST   /admin/video/jobs/:uuid/retry         puts a failed or stuck runner job back in the queue
 *   GET    /admin/diagnostics                    what's configured, and work still waiting
 *
 * Keys come made: a browser (or the CLI) makes them, because making an RSA key
 * costs more CPU than a Worker request gets on the free plan. `keys` is
 * [{ algorithm: "RSASSA-PKCS1-v1_5" | "Ed25519", publicJwk, privateJwk }], checked
 * for shape and that each private half matches its public half.
 */

type Env = { Bindings: RequestContext; Variables: { account: Account; scopes: string[] } };
type C = Context<Env>;

export const adminApi = new Hono<Env>();

const error = (c: C, status: 400 | 403 | 404 | 409 | 422, message: string) => c.json({ error: message }, status);
const num = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);
const iso = (s: number | null) => (s ? new Date(s * 1000).toISOString() : null);
const body = async <T>(c: C): Promise<Partial<T>> => (await c.req.json<Partial<T>>().catch(() => ({}))) ?? {};

adminApi.use("*", async (c, next) => {
  if (c.get("account").role !== "admin") return error(c, 403, "Admins only");
  await next();
});

const personView = (p: LocalPerson) => ({
  id: String(p.id),
  username: p.username,
  display_name: p.displayName,
  role: p.role,
  created_at: iso(p.createdAt),
  banned: p.banned,
  deleted: p.deleted,
  also_known_as: p.alsoKnownAs,
  moved_to: p.movedTo,
  keys: p.keys,
});

/** A local account on this domain. */
async function localAccount(c: C): Promise<Account | null> {
  const account = await accountById(c.env.bindings.DB, num(c.req.param("id")) ?? -1);
  return account && !account.apId && account.domain === c.env.domain.domain ? account : null;
}

const httpsActor = (v: unknown) => {
  if (typeof v !== "string") return null;
  try {
    const url = new URL(v.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};

const log = (c: C, action: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ palm: "admin", action, by: c.get("account").username, ...extra }));

// --- people ---------------------------------------------------------------------

adminApi.get("/people", async (c) => {
  const people = await localPeople(c.env.bindings.DB, c.env.domain.domain, c.req.query("q") ?? "", 50, num(c.req.query("offset")) ?? 0);
  return c.json(people.map(personView));
});

adminApi.post("/people", async (c) => {
  const db = c.env.bindings.DB;
  const input = await body<{ username: string; password: string; admin: boolean; keys: unknown }>(c);
  const username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  if (!LOCAL_NAME.test(username)) return error(c, 422, "Usernames are 1 to 20 lowercase letters, digits or underscores");
  const keys = checkKeyPairs(input.keys);
  if (typeof keys === "string") return error(c, 422, keys);
  const given = typeof input.password === "string" && input.password ? input.password : null;
  if (given && given.length < 8) return error(c, 422, "Passwords are at least 8 characters");
  // Made here when none is given, and shown once.
  const password = given ?? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(15)))).replace(/\+/g, "-").replace(/\//g, "_");
  const created = await createLocalAccount(db, {
    domain: c.env.domain.domain,
    username,
    passwordHash: await hashPassword(password),
    role: input.admin === true ? "admin" : "user",
    keyPairs: keys,
  });
  if (!created) return error(c, 409, "That name is taken by a person or a community");
  log(c, "user_create", { username });
  const person = (await localPeople(db, c.env.domain.domain, username, 1))[0]!;
  return c.json({ person: personView(person), ...(given ? {} : { password }) });
});

adminApi.post("/people/:id/keys", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  const keys = checkKeyPairs((await body<{ keys: unknown }>(c)).keys);
  if (typeof keys === "string") return error(c, 422, keys);
  await replaceAccountKeys(c.env.bindings.DB, account.id, keys);
  log(c, "user_keys", { username: account.username });
  return c.body(null, 204);
});

adminApi.put("/people/:id/aliases", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  const raw = (await body<{ aliases: unknown[] }>(c)).aliases;
  const aliases = (Array.isArray(raw) ? raw : []).map(httpsActor);
  if (aliases.some((a) => a === null) || aliases.length > 10) return error(c, 422, "Aliases are up to 10 https actor IDs");
  await setAlsoKnownAs(c.env.bindings.DB, account.id, aliases as string[]);
  log(c, "user_alias", { username: account.username, aliases });
  return c.body(null, 204);
});

adminApi.put("/people/:id/move", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  const raw = (await body<{ target: unknown }>(c)).target;
  const target = raw === null ? null : httpsActor(raw);
  if (raw !== null && !target) return error(c, 422, "The target is the new account's https actor ID");
  if (target === urls.user(account.domain, account.username)) return error(c, 422, "An account can't move to itself");
  await setMovedTo(c.env.bindings.DB, account.id, target);
  log(c, "user_move", { username: account.username, target });
  return c.body(null, 204);
});

adminApi.put("/people/:id/role", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  const role = (await body<{ role: string }>(c)).role;
  if (role !== "user" && role !== "admin") return error(c, 422, "role is user or admin");
  if (account.id === c.get("account").id && role !== "admin") return error(c, 422, "You can't take away your own admin role");
  await c.env.bindings.DB.prepare("UPDATE accounts SET role = ? WHERE id = ?").bind(role, account.id).run();
  log(c, "user_role", { username: account.username, role });
  return c.body(null, 204);
});

adminApi.delete("/people/:id", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  if (account.id === c.get("account").id) return error(c, 422, "You can't delete your own account here");
  // Other servers are told on the next cron run.
  await deleteLocalAccount(c.env.bindings.DB, account.id, c.req.query("keep_posts") !== "true");
  log(c, "user_delete", { username: account.username });
  return c.body(null, 204);
});

adminApi.get("/people/:id/export", async (c) => {
  const account = await localAccount(c);
  const data = account ? await exportAccountData(c.env.bindings.DB, account.id) : null;
  if (!account || !data) return error(c, 404, "There's no such person here");
  log(c, "user_export", { username: account.username });
  return c.json(data, 200, { "content-disposition": `attachment; filename="${account.username}@${account.domain}.json"` });
});

adminApi.post("/people/:id/import", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "There's no such person here");
  const input = await body<{ text: string; via: string }>(c);
  if (input.via !== undefined && input.via !== "mastodon" && input.via !== "lemmy") return error(c, 422, "via is mastodon or lemmy");
  const follows = typeof input.text === "string" ? followsIn(input.text.slice(0, 2_000_000), input.via) : [];
  if (!follows.length) return error(c, 422, "No follows found: give Mastodon's following_accounts.csv, Lemmy's settings export or palm's export");
  for (let i = 0; i < follows.length; i += 50) await queueFollowImports(c.env.bindings.DB, account.id, follows.slice(i, i + 50));
  log(c, "user_import", { username: account.username, follows: follows.length });
  // The cron sends 5 a run, every 10 minutes.
  return c.json({ queued: follows.length, hours: Math.ceil(follows.length / 30) });
});

// --- communities -------------------------------------------------------------------

adminApi.get("/communities", async (c) => {
  const list = await localCommunities(c.env.bindings.DB, c.env.domain.domain);
  return c.json(list.map((x) => ({ id: String(x.id), name: x.name, title: x.title, created_at: iso(x.createdAt), keys: x.keys })));
});

adminApi.post("/communities", async (c) => {
  const input = await body<{ name: string; title: string; description: string; keys: unknown }>(c);
  const name = typeof input.name === "string" ? input.name.trim().toLowerCase() : "";
  if (!LOCAL_NAME.test(name)) return error(c, 422, "Community names are 1 to 20 lowercase letters, digits or underscores");
  const keys = checkKeyPairs(input.keys);
  if (typeof keys === "string") return error(c, 422, keys);
  const created = await createCommunityWithKeys(c.env.bindings.DB, {
    domain: c.env.domain.domain,
    name,
    title: (typeof input.title === "string" && input.title.trim() ? input.title.trim() : name).slice(0, 100),
    description: typeof input.description === "string" && input.description.trim() ? input.description.trim().slice(0, 10_000) : null,
    keyPairs: keys,
  });
  if (!created) return error(c, 409, "That name is taken by a person or a community");
  log(c, "community_create", { name });
  return c.json({ id: String(created.id), name: created.name, title: created.title });
});

adminApi.post("/communities/:id/keys", async (c) => {
  const db = c.env.bindings.DB;
  const id = num(c.req.param("id")) ?? -1;
  const community = (await localCommunities(db, c.env.domain.domain)).find((x) => x.id === id);
  if (!community) return error(c, 404, "There's no such community here");
  const keys = checkKeyPairs((await body<{ keys: unknown }>(c)).keys);
  if (typeof keys === "string") return error(c, 422, keys);
  await replaceCommunityKeys(db, id, keys);
  log(c, "community_keys", { name: community.name });
  return c.body(null, 204);
});

// --- invites and spare keys -----------------------------------------------------------

/** A list of key sets, each checked. */
function keySets(value: unknown, max: number): KeyPairJwk[][] | string {
  if (!Array.isArray(value) || !value.length || value.length > max) return `Give 1 to ${max} key sets`;
  const out: KeyPairJwk[][] = [];
  for (const set of value) {
    const keys = checkKeyPairs(set);
    if (typeof keys === "string") return keys;
    out.push(keys);
  }
  return out;
}

adminApi.get("/invites", async (c) => {
  const list = await invitesOf(c.env.bindings.DB, c.env.domain.domain);
  return c.json(list.map((i) => ({ code: i.code, created_at: iso(i.createdAt), used_at: iso(i.usedAt), used_by: i.usedBy })));
});

adminApi.post("/invites", async (c) => {
  const sets = keySets((await body<{ invites: unknown }>(c)).invites, 20);
  if (typeof sets === "string") return error(c, 422, sets);
  const invites = sets.map((keyPairs) => ({ code: inviteCode(), keyPairs }));
  await createInvites(c.env.bindings.DB, c.env.domain.domain, invites);
  log(c, "invite_create", { count: invites.length });
  return c.json({ codes: invites.map((i) => i.code) });
});

adminApi.delete("/invites/:code", async (c) => {
  if (!(await deleteInvite(c.env.bindings.DB, c.env.domain.domain, c.req.param("code")))) return error(c, 404, "There's no such unused invite");
  return c.body(null, 204);
});

adminApi.get("/spare-keys", async (c) => c.json({ count: await countSpareKeys(c.env.bindings.DB) }));

adminApi.post("/spare-keys", async (c) => {
  const sets = keySets((await body<{ key_sets: unknown }>(c)).key_sets, 50);
  if (typeof sets === "string") return error(c, 422, sets);
  for (const keys of sets) await addSpareKeys(c.env.bindings.DB, keys);
  log(c, "keys_stock", { count: sets.length });
  return c.json({ count: await countSpareKeys(c.env.bindings.DB) });
});

// --- video and diagnostics ------------------------------------------------------------

const MIB = 1024 * 1024;
const defaultQuotaMb = (env: RequestContext["bindings"]) => {
  const mb = Number(env.PALM_VIDEO_QUOTA_MB ?? 2048);
  return Math.max(0, Number.isFinite(mb) ? mb : 2048);
};
const transcoderOf = (env: RequestContext["bindings"]) =>
  typeof env.STREAM?.upload === "function" ? "stream" : typeof env.PEERTUBE_RUNNER_TOKEN === "string" && env.PEERTUBE_RUNNER_TOKEN.length >= 16 ? "runner" : null;

adminApi.get("/video", async (c) => {
  const env = c.env.bindings;
  const [usage, runners, jobs] = await Promise.all([videoUsage(env.DB, c.env.domain.domain), runnerSummaries(env.DB), runnerJobSummary(env.DB)]);
  const defaultMb = defaultQuotaMb(env);
  return c.json({
    uploads: env.MEDIA !== undefined,
    transcoder: transcoderOf(env),
    frames: typeof env.MEDIA_TRANSFORMS?.input === "function",
    default_quota_mb: defaultMb,
    people: usage.map((u) => ({
      id: String(u.id),
      username: u.username,
      used_bytes: u.usedBytes,
      videos: u.videos,
      quota_mb: u.quotaMb,
      quota_bytes: (u.quotaMb ?? defaultMb) * MIB,
    })),
    runners: runners.map((r) => ({ id: r.id, name: r.name, description: r.description, last_contact: iso(r.lastContact), created_at: iso(r.createdAt), working: r.working })),
    jobs: {
      counts: jobs.counts,
      recent: jobs.recent.map((j) => ({
        uuid: j.uuid,
        post_id: String(j.postId),
        type: j.type,
        resolution: j.resolution,
        state: j.state,
        progress: j.progress,
        failures: j.failures,
        error: j.error,
        runner: j.runner,
        updated_at: iso(j.updatedAt),
      })),
    },
  });
});

adminApi.put("/people/:id/video-quota", async (c) => {
  const account = await localAccount(c);
  if (!account) return error(c, 404, "No such person");
  const mb = (await body<{ mb: unknown }>(c)).mb;
  if (mb !== null && (typeof mb !== "number" || !Number.isInteger(mb) || mb < 0 || mb > 10_000_000)) return error(c, 422, "mb is a whole number of megabytes, or null");
  await setVideoQuota(c.env.bindings.DB, account.id, mb);
  log(c, "video_quota", { username: account.username, mb });
  return c.json({ quota_mb: mb, quota_bytes: (mb ?? defaultQuotaMb(c.env.bindings)) * MIB });
});

adminApi.post("/video/jobs/:uuid/retry", async (c) => {
  const done = await retryRunnerJob(c.env.bindings.DB, c.req.param("uuid"));
  if (!done) return error(c, 404, "No such job waiting");
  log(c, "runner_job_retry", { uuid: c.req.param("uuid") });
  return c.json({ ok: true });
});

adminApi.get("/diagnostics", async (c) => {
  const env = c.env.bindings as RequestContext["bindings"] & Record<string, unknown>;
  const has = (name: string) => env[name] !== undefined && env[name] !== null;
  return c.json({
    bindings: {
      media: has("MEDIA"),
      queue: has("QUEUE"),
      stream: transcoderOf(c.env.bindings) === "stream",
      runner_token: transcoderOf(c.env.bindings) === "runner",
      media_transforms: has("MEDIA_TRANSFORMS"),
    },
    backlog: await backlog(c.env.bindings.DB),
  });
});
