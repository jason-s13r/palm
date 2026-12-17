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
