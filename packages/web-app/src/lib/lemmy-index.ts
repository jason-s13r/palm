import type { LCommunityView } from "./api.ts";
import { remoteGet } from "./remote.ts";

/**
 * Communities across Lemmy, including ones palm hasn't heard of: asked of big
 * Lemmy servers, which know most of the network's communities. The browser
 * asks them itself (palm's /remote reads them when their CORS rules refuse).
 */
const HUBS = ["lemmy.world", "lemmy.ml"];

export interface FoundCommunity {
  actorId: string;
  /** name@host, as palm addresses it. */
  handle: string;
  name: string;
  title: string;
  icon: string | null;
  description: string;
  subscribers: number;
  nsfw: boolean;
}

function toFound(v: LCommunityView): FoundCommunity | null {
  const c = v.community as LCommunityView["community"] & { actor_id?: string; description?: string | null; nsfw?: boolean };
  if (!c.actor_id) return null;
  let host: string;
  try {
    host = new URL(c.actor_id).host;
  } catch {
    return null;
  }
  return {
    actorId: c.actor_id,
    handle: `${c.name}@${host}`,
    name: c.name,
    title: c.title || c.name,
    icon: c.icon ?? null,
    description: c.description ?? "",
    subscribers: v.counts?.subscribers ?? 0,
    nsfw: !!c.nsfw,
  };
}

function merge(lists: LCommunityView[][]): FoundCommunity[] {
  const seen = new Map<string, FoundCommunity>();
  for (const list of lists)
    for (const v of list) {
      const f = toFound(v);
      // The same community from two hubs: keep the larger count (the hub nearer its home sees more).
      if (f && (!seen.has(f.actorId) || seen.get(f.actorId)!.subscribers < f.subscribers)) seen.set(f.actorId, f);
    }
  return [...seen.values()].filter((f) => !f.nsfw).sort((a, b) => b.subscribers - a.subscribers);
}

/** Communities matching words, from the hubs' own search. */
export async function searchCommunities(q: string): Promise<FoundCommunity[]> {
  const lists = await Promise.all(
    HUBS.map((hub) =>
      remoteGet<{ communities?: LCommunityView[] }>(hub, "/api/v3/search", { q, type_: "Communities", listing_type: "All", sort: "TopAll", limit: 20 })
        .then((r) => r.communities ?? [])
        .catch(() => []),
    ),
  );
  return merge(lists);
}

/** The busiest communities across Lemmy this month, a page at a time. */
export async function topCommunities(page = 1): Promise<FoundCommunity[]> {
  const r = await remoteGet<{ communities?: LCommunityView[] }>(HUBS[0]!, "/api/v3/community/list", { type_: "All", sort: "TopMonth", limit: 30, page }).catch(
    () => ({ communities: [] }),
  );
  return merge([r.communities ?? []]);
}
