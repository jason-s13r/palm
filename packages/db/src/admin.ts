/**
 * What an instance's admins do that no app's API covers: making accounts and
 * communities with keys made elsewhere (a browser, or the CLI), replacing an
 * actor's keys, aliases and moves, exports, follow imports and invites. The
 * keys come in made, because making them costs more CPU than a Worker request
 * gets on the free plan.
 */
import { toAccount, type AccountRow } from "./accounts.ts";
import { toCommunity, type CommunityRow } from "./communities.ts";
import type { Account } from "./accounts.ts";
import type { Community } from "./communities.ts";
import type { InviteKeyPair } from "./moderation.ts";

const now = () => Math.floor(Date.now() / 1000);

/** Whether a name is taken on a domain, by a person or a local community: they share WebFinger. */
export async function localNameTaken(db: D1Database, domain: string, name: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM accounts WHERE domain = ?1 AND username = ?2 UNION SELECT 1 FROM communities WHERE domain = ?1 AND name = ?2 AND ap_id IS NULL")
    .bind(domain, name)
    .first();
  return !!row;
}

const keyInserts = (db: D1Database, table: "actor_keys" | "community_keys", column: string, ownerId: number, pairs: InviteKeyPair[], at: number) =>
  pairs.map((k) =>
    db
      .prepare(`INSERT OR REPLACE INTO ${table} (${column}, algorithm, public_jwk, private_jwk, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(ownerId, k.algorithm, JSON.stringify(k.publicJwk), JSON.stringify(k.privateJwk), at),
  );

/** Creates a local account with its keys. Null when the name is taken. */
export async function createLocalAccount(
  db: D1Database,
  a: { domain: string; username: string; passwordHash: string; role: "user" | "admin"; keyPairs: InviteKeyPair[] },
): Promise<Account | null> {
  if (await localNameTaken(db, a.domain, a.username)) return null;
  const at = now();
  const row = await db
    .prepare("INSERT INTO accounts (domain, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *")
    .bind(a.domain, a.username, a.passwordHash, a.role, at)
    .first<AccountRow>();
  const account = toAccount(row!);
  await db.batch(keyInserts(db, "actor_keys", "account_id", account.id, a.keyPairs, at));
  return account;
}

/** Replaces a local account's keys: other servers read the new ones from its actor. */
export async function replaceAccountKeys(db: D1Database, accountId: number, pairs: InviteKeyPair[]): Promise<void> {
  await db.batch([
    ...keyInserts(db, "actor_keys", "account_id", accountId, pairs, now()),
    db.prepare("UPDATE accounts SET profile_version = profile_version + 1 WHERE id = ?").bind(accountId),
  ]);
}

/** Creates a local community with its keys. Null when the name is taken. */
export async function createCommunityWithKeys(
  db: D1Database,
  c: { domain: string; name: string; title: string; description: string | null; keyPairs: InviteKeyPair[] },
): Promise<Community | null> {
  if (await localNameTaken(db, c.domain, c.name)) return null;
  const at = now();
  const row = await db
    .prepare("INSERT INTO communities (domain, name, title, description, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *")
    .bind(c.domain, c.name, c.title, c.description, at)
    .first<CommunityRow>();
  const community = toCommunity(row!);
  await db.batch(keyInserts(db, "community_keys", "community_id", community.id, c.keyPairs, at));
  return community;
}

export async function replaceCommunityKeys(db: D1Database, communityId: number, pairs: InviteKeyPair[]): Promise<void> {
  await db.batch(keyInserts(db, "community_keys", "community_id", communityId, pairs, now()));
}

export interface LocalPerson {
  id: number;
  username: string;
  displayName: string | null;
  role: "user" | "admin";
  createdAt: number;
  banned: boolean;
  deleted: boolean;
  alsoKnownAs: string[];
  movedTo: string | null;
  /** The key algorithms it has. */
  keys: string[];
}

/** Local accounts, newest first, optionally filtered by name. */
export async function localPeople(db: D1Database, domain: string, q: string, limit = 50, offset = 0): Promise<LocalPerson[]> {
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const { results } = await db
    .prepare(
      `SELECT a.id, a.username, a.display_name, a.role, a.created_at, a.banned_at, a.deleted_at, a.also_known_as, a.moved_to,
              (SELECT group_concat(algorithm) FROM actor_keys k WHERE k.account_id = a.id) AS keys
       FROM accounts a WHERE a.domain = ? AND a.ap_id IS NULL AND (a.username LIKE ? ESCAPE '\\' OR a.display_name LIKE ? ESCAPE '\\')
       ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    )
    .bind(domain, like, like, limit, offset)
    .all<{
      id: number;
      username: string;
      display_name: string | null;
      role: "user" | "admin";
      created_at: number;
      banned_at: number | null;
      deleted_at: number | null;
      also_known_as: string | null;
      moved_to: string | null;
      keys: string | null;
    }>();
  return results.map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    role: r.role,
    createdAt: r.created_at,
    banned: r.banned_at !== null,
    deleted: r.deleted_at !== null,
    alsoKnownAs: r.also_known_as ? (JSON.parse(r.also_known_as) as string[]) : [],
    movedTo: r.moved_to,
    keys: r.keys ? r.keys.split(",") : [],
  }));
}

export interface LocalCommunitySummary {
  id: number;
  name: string;
  title: string;
  createdAt: number;
  keys: string[];
}

export async function localCommunities(db: D1Database, domain: string, limit = 200): Promise<LocalCommunitySummary[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name, c.title, c.created_at, (SELECT group_concat(algorithm) FROM community_keys k WHERE k.community_id = c.id) AS keys
       FROM communities c WHERE c.domain = ? AND c.ap_id IS NULL ORDER BY c.name LIMIT ?`,
    )
    .bind(domain, limit)
    .all<{ id: number; name: string; title: string; created_at: number; keys: string | null }>();
  return results.map((r) => ({ id: r.id, name: r.name, title: r.title, createdAt: r.created_at, keys: r.keys ? r.keys.split(",") : [] }));
}

/** Invites, each with the keys whoever signs up with it gets. */
export async function createInvites(db: D1Database, domain: string, invites: { code: string; keyPairs: InviteKeyPair[] }[]): Promise<void> {
  const at = now();
  await db.batch(
    invites.map((i) => db.prepare("INSERT INTO invites (code, domain, key_pairs, created_at) VALUES (?, ?, ?, ?)").bind(i.code, domain, JSON.stringify(i.keyPairs), at)),
  );
}

export interface InviteSummary {
  code: string;
  createdAt: number;
  usedAt: number | null;
  usedBy: string | null;
}

export async function invitesOf(db: D1Database, domain: string, limit = 100): Promise<InviteSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT i.code, i.created_at, i.used_at, a.username FROM invites i LEFT JOIN accounts a ON a.id = i.used_by
       WHERE i.domain = ? ORDER BY i.used_at IS NOT NULL, i.created_at DESC LIMIT ?`,
    )
    .bind(domain, limit)
    .all<{ code: string; created_at: number; used_at: number | null; username: string | null }>();
  return results.map((r) => ({ code: r.code, createdAt: r.created_at, usedAt: r.used_at, usedBy: r.username }));
}

/** Withdraws an unused invite. */
export async function deleteInvite(db: D1Database, domain: string, code: string): Promise<boolean> {
  const done = await db.prepare("DELETE FROM invites WHERE code = ? AND domain = ? AND used_by IS NULL AND used_at IS NULL").bind(code, domain).run();
  return done.meta.changes > 0;
}

/** An account's profile, posts, follows and followers, as the CLI's export writes them. */
export async function exportAccountData(db: D1Database, accountId: number): Promise<Record<string, unknown> | null> {
  const account = await db
    .prepare("SELECT username, domain, display_name, bio, avatar_url, header_url, created_at, also_known_as, moved_to FROM accounts WHERE id = ? AND ap_id IS NULL")
    .bind(accountId)
    .first();
  if (!account) return null;
  const [posts, following, followers, communities] = await Promise.all([
    db
      .prepare("SELECT id, title, content_source, content_html, link_url, visibility, parent_id, community_id, created_at, updated_at FROM posts WHERE account_id = ? AND deleted_at IS NULL ORDER BY id")
      .bind(accountId)
      .all(),
    db
      .prepare("SELECT COALESCE(a.ap_id, 'https://' || a.domain || '/users/' || lower(a.username)) AS id FROM account_follows f JOIN accounts a ON a.id = f.target_id WHERE f.account_id = ?")
      .bind(accountId)
      .all<{ id: string }>(),
    db.prepare("SELECT actor_id AS id FROM followers WHERE account_id = ? AND pending = 0").bind(accountId).all<{ id: string }>(),
    db
      .prepare(
        "SELECT COALESCE(c.ap_id, 'https://' || c.domain || '/c/' || lower(c.name)) AS id FROM community_subscriptions s JOIN communities c ON c.id = s.community_id WHERE s.account_id = ?",
      )
      .bind(accountId)
      .all<{ id: string }>(),
  ]);
  return {
    exported_at: new Date().toISOString(),
    account,
    posts: posts.results,
    following: following.results.map((r) => r.id),
    followers: followers.results.map((r) => r.id),
    communities: communities.results.map((r) => r.id),
  };
}

// --- video: quotas, runners and their jobs -----------------------------------------

/** A person's own video quota in MB, when an admin set one (null: the instance's default). */
export async function videoQuotaOf(db: D1Database, accountId: number): Promise<number | null> {
  return (await db.prepare("SELECT video_quota_mb FROM accounts WHERE id = ?").bind(accountId).first<{ video_quota_mb: number | null }>())?.video_quota_mb ?? null;
}

export async function setVideoQuota(db: D1Database, accountId: number, mb: number | null): Promise<void> {
  await db.prepare("UPDATE accounts SET video_quota_mb = ? WHERE id = ?").bind(mb, accountId).run();
}

export interface VideoUsage {
  id: number;
  username: string;
  usedBytes: number;
  videos: number;
  quotaMb: number | null;
}

/** Who uses the most video storage (uploads other than pictures), and anyone with their own quota. */
export async function videoUsage(db: D1Database, domain: string, limit = 50): Promise<VideoUsage[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.username, a.video_quota_mb,
              COALESCE(SUM(m.size), 0) AS used, COUNT(m.id) AS n
       FROM accounts a LEFT JOIN media m ON m.account_id = a.id AND m.content_type NOT LIKE 'image/%'
       WHERE a.domain = ? AND a.ap_id IS NULL AND a.deleted_at IS NULL
       GROUP BY a.id HAVING used > 0 OR a.video_quota_mb IS NOT NULL
       ORDER BY used DESC LIMIT ?`,
    )
    .bind(domain, limit)
    .all<{ id: number; username: string; video_quota_mb: number | null; used: number; n: number }>();
  return results.map((r) => ({ id: r.id, username: r.username, usedBytes: r.used, videos: r.n, quotaMb: r.video_quota_mb }));
}

export interface RunnerSummary {
  id: number;
  name: string;
  description: string | null;
  lastContact: number | null;
  createdAt: number;
  /** Jobs it holds now. */
  working: number;
}

export async function runnerSummaries(db: D1Database): Promise<RunnerSummary[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.name, r.description, r.last_contact, r.created_at,
              (SELECT COUNT(*) FROM runner_jobs j WHERE j.runner_id = r.id AND j.state = 'processing') AS working
       FROM runners r ORDER BY r.last_contact DESC NULLS LAST`,
    )
    .all<{ id: number; name: string; description: string | null; last_contact: number | null; created_at: number; working: number }>();
  return results.map((r) => ({ id: r.id, name: r.name, description: r.description, lastContact: r.last_contact, createdAt: r.created_at, working: r.working }));
}

export interface RunnerJobSummary {
  uuid: string;
  postId: number;
  type: string;
  resolution: number;
  state: string;
  progress: number | null;
  failures: number;
  error: string | null;
  runner: string | null;
  updatedAt: number;
}

/** Runner jobs by state, and the most recent ones (failed first). */
export async function runnerJobSummary(db: D1Database, limit = 40): Promise<{ counts: Record<string, number>; recent: RunnerJobSummary[] }> {
  const [counts, recent] = await Promise.all([
    db.prepare("SELECT state, COUNT(*) AS n FROM runner_jobs GROUP BY state").all<{ state: string; n: number }>(),
    db
      .prepare(
        `SELECT j.uuid, j.post_id, j.type, j.resolution, j.state, j.progress, j.failures, j.error, j.updated_at, r.name AS runner
         FROM runner_jobs j LEFT JOIN runners r ON r.id = j.runner_id
         ORDER BY CASE j.state WHEN 'errored' THEN 0 WHEN 'processing' THEN 1 WHEN 'pending' THEN 2 ELSE 3 END, j.updated_at DESC LIMIT ?`,
      )
      .bind(limit)
      .all<{ uuid: string; post_id: number; type: string; resolution: number; state: string; progress: number | null; failures: number; error: string | null; updated_at: number; runner: string | null }>(),
  ]);
  return {
    counts: Object.fromEntries(counts.results.map((r) => [r.state, r.n])),
    recent: recent.results.map((r) => ({
      uuid: r.uuid,
      postId: r.post_id,
      type: r.type,
      resolution: r.resolution,
      state: r.state,
      progress: r.progress,
      failures: r.failures,
      error: r.error,
      runner: r.runner,
      updatedAt: r.updated_at,
    })),
  };
}

/** Puts a failed or stuck job back in the queue, for any runner to take. */
export async function retryRunnerJob(db: D1Database, uuid: string): Promise<boolean> {
  const done = await db
    .prepare("UPDATE runner_jobs SET state = 'pending', runner_id = NULL, job_token_hash = NULL, progress = NULL, failures = 0, error = NULL, updated_at = ? WHERE uuid = ? AND state != 'completed'")
    .bind(now(), uuid)
    .run();
  return done.meta.changes > 0;
}

/** Work waiting in palm's own tables: what the cron and the queue still have to do. */
export async function backlog(db: D1Database): Promise<Record<string, number>> {
  const one = (sql: string) => db.prepare(sql).first<{ n: number }>().then((r) => r?.n ?? 0).catch(() => 0);
  const [followImports, moves, deletes, spareKeys, invites, scheduled] = await Promise.all([
    one("SELECT COUNT(*) AS n FROM follow_imports"),
    one("SELECT COUNT(*) AS n FROM accounts WHERE ap_id IS NULL AND moved_to IS NOT NULL AND move_sent_at IS NULL AND deleted_at IS NULL"),
    one("SELECT COUNT(DISTINCT a.id) AS n FROM accounts a JOIN followers f ON f.account_id = a.id WHERE a.ap_id IS NULL AND a.deleted_at IS NOT NULL"),
    one("SELECT COUNT(*) AS n FROM spare_keys"),
    one("SELECT COUNT(*) AS n FROM invites WHERE used_by IS NULL AND used_at IS NULL"),
    one("SELECT COUNT(*) AS n FROM scheduled_statuses"),
  ]);
  return { follow_imports: followImports, moves, deletes, spare_keys: spareKeys, unused_invites: invites, scheduled_posts: scheduled };
}
