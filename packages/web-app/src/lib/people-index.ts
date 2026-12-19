import type { MAccount } from "./api.ts";
import { remoteGet } from "./remote.ts";

/**
 * People with feeds to follow, from Mastodon servers' own directories (people
 * who chose to be listed). Their accounts are written as the server knows
 * them, so `acct` gets the server added where it's one of its own.
 */
const BIG = "mastodon.social";

/** The most active listed people on `server`, its own or (with wider) all it knows. */
export async function serverDirectory(server: string, wider = false, offset = 0): Promise<MAccount[]> {
  const list = await remoteGet<MAccount[]>(server, "/api/v1/directory", { local: wider ? "false" : "true", order: "active", limit: 40, offset }).catch(() => []);
  return (Array.isArray(list) ? list : []).filter((a) => !a.bot).map((a) => ({ ...a, id: `${server}:${a.id}`, acct: a.acct.includes("@") ? a.acct : `${a.acct}@${server}` }));
}

/** Listed people across Mastodon: what mastodon.social's directory knows. */
export const everywhere = (offset = 0) => serverDirectory(BIG, true, offset);

/** A region's listed people, from its Mastodon servers. */
export async function regionPeople(servers: string[]): Promise<MAccount[]> {
  const lists = await Promise.all(servers.map((s) => serverDirectory(s)));
  return lists.flat();
}
