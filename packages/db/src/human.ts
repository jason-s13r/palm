/**
 * human.json vouches (codeberg.org/robida/human.json, protocol 0.1.1): the
 * sites a person vouches for as written by a human. A vouch covers every
 * page under its URL; removing it is the only way to revoke one.
 */

export interface Vouch {
  url: string;
  /** YYYY-MM-DD, as the protocol has it. */
  vouchedAt: string;
}

/** Enough for anyone's real list, and a cap on the file's size. */
export const MAX_VOUCHES = 500;

/**
 * A URL as human.json compares them: http or https, host in lower case,
 * default ports dropped, no query, fragment or trailing slash. Null when it
 * isn't a web address.
 */
export function humanUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.protocol}//${url.host.toLowerCase()}${path}`;
}

export async function vouchesOf(db: D1Database, accountId: number): Promise<Vouch[]> {
  const { results } = await db
    .prepare("SELECT url, vouched_at FROM human_vouches WHERE account_id = ? ORDER BY vouched_at DESC, url")
    .bind(accountId)
    .all<{ url: string; vouched_at: string }>();
  return results.map((r) => ({ url: r.url, vouchedAt: r.vouched_at }));
}

/** Vouches for a site; vouching again keeps the first date. False when the list is full. */
export async function addVouch(db: D1Database, accountId: number, url: string, today = new Date().toISOString().slice(0, 10)): Promise<boolean> {
  const count = await db.prepare("SELECT COUNT(*) AS n FROM human_vouches WHERE account_id = ?").bind(accountId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_VOUCHES) {
    const existing = await db.prepare("SELECT 1 FROM human_vouches WHERE account_id = ? AND url = ?").bind(accountId, url).first();
    return existing !== null;
  }
  await db.prepare("INSERT OR IGNORE INTO human_vouches (account_id, url, vouched_at) VALUES (?, ?, ?)").bind(accountId, url, today).run();
  return true;
}

export async function removeVouch(db: D1Database, accountId: number, url: string): Promise<void> {
  await db.prepare("DELETE FROM human_vouches WHERE account_id = ? AND url = ?").bind(accountId, url).run();
}

/** Whether a vouch for `site` covers `url`: the same address, or a page under it. */
export const covers = (site: string, url: string) => url === site || url.startsWith(`${site}/`);

/** The vouches of palm's own people, by their sites (https://domain/@name). */
export async function localVouches(db: D1Database, domain: string, sites: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const names = new Map<string, string>();
  for (const site of sites) {
    const m = new RegExp(`^https://${domain.replace(/\./g, "\\.")}/@([^/@]+)$`).exec(site);
    if (m) names.set(decodeURIComponent(m[1]!).toLowerCase(), site);
  }
  if (!names.size) return out;
  const list = [...names.keys()];
  const { results } = await db
    .prepare(
      `SELECT lower(a.username) AS name, v.url FROM accounts a LEFT JOIN human_vouches v ON v.account_id = a.id
       WHERE a.ap_id IS NULL AND a.banned_at IS NULL AND (a.actor_type IS NULL OR a.actor_type != 'Service')
         AND lower(a.username) IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(list))
    .all<{ name: string; url: string | null }>();
  for (const r of results) {
    const site = names.get(r.name)!;
    const urls = out.get(site) ?? [];
    if (r.url) urls.push(r.url);
    out.set(site, urls);
  }
  return out;
}

export interface HumanDoc {
  vouches: string[] | null;
  fetchedAt: number;
}

export async function humanDocs(db: D1Database, sites: string[]): Promise<Map<string, HumanDoc>> {
  const out = new Map<string, HumanDoc>();
  for (let i = 0; i < sites.length; i += 50) {
    const chunk = sites.slice(i, i + 50);
    const { results } = await db
      .prepare(`SELECT url, vouches, fetched_at FROM human_docs WHERE url IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(chunk))
      .all<{ url: string; vouches: string | null; fetched_at: number }>();
    for (const r of results) out.set(r.url, { vouches: r.vouches ? (JSON.parse(r.vouches) as string[]) : null, fetchedAt: r.fetched_at });
  }
  return out;
}

export async function storeHumanDoc(db: D1Database, site: string, vouches: string[] | null): Promise<void> {
  await db
    .prepare("INSERT INTO human_docs (url, vouches, fetched_at) VALUES (?, ?, ?) ON CONFLICT (url) DO UPDATE SET vouches = excluded.vouches, fetched_at = excluded.fetched_at")
    .bind(site, vouches ? JSON.stringify(vouches) : null, Math.floor(Date.now() / 1000))
    .run();
}

/**
 * Who palm knows vouches for a site: its own people (as https://domain/@name)
 * and the human.json files it has read. Anyone else's vouches it hasn't seen.
 */
export async function vouchersOf(db: D1Database, domain: string, url: string, limit = 200): Promise<string[]> {
  // A vouch covers its URL and the pages under it.
  const local = await db
    .prepare(
      `SELECT DISTINCT a.username FROM human_vouches v JOIN accounts a ON a.id = v.account_id
       WHERE a.ap_id IS NULL AND a.banned_at IS NULL AND (v.url = ?1 OR substr(?1, 1, length(v.url) + 1) = v.url || '/')
       ORDER BY v.vouched_at DESC LIMIT ?2`,
    )
    .bind(url, limit)
    .all<{ username: string }>();
  const remote = await db
    .prepare(
      `SELECT DISTINCT d.url FROM human_docs d, json_each(d.vouches) j
       WHERE d.vouches IS NOT NULL AND (j.value = ?1 OR substr(?1, 1, length(j.value) + 1) = j.value || '/') LIMIT ?2`,
    )
    .bind(url, limit)
    .all<{ url: string }>();
  const own = local.results.map((r) => `https://${domain}/@${encodeURIComponent(r.username)}`);
  return [...new Set([...own, ...remote.results.map((r) => r.url)])].filter((u) => u !== url).slice(0, limit);
}
