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
  /** A PeerTube channel, which Lemmy servers list among communities. */
  channel?: boolean;
}

/** Whether a community's actor is a PeerTube channel rather than a Lemmy community. */
export const isPeerTubeChannel = (actorId: string) => /\/video-channels\//.test(actorId);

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
    channel: isPeerTubeChannel(c.actor_id),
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

/**
 * Places with Lemmy servers of their own. Lemmy keeps no region on a
 * community, so a region is its servers' own communities, plus communities
 * elsewhere whose name, title or description names the place.
 */
export interface Region {
  id: string;
  label: string;
  /** Servers for people there. */
  servers: string[];
  /** Words that name the place, matched as whole words. */
  words: string[];
  /** Mastodon servers for people there, whose directories list their people. */
  mastodon?: string[];
}
export const REGIONS: readonly Region[] = [
  { id: "nz", label: "New Zealand", servers: ["lemmy.nz"], words: ["new zealand", "aotearoa", "nz", "kiwi"], mastodon: ["mastodon.nz"] },
  { id: "au", label: "Australia", servers: ["aussie.zone"], words: ["australia", "aussie", "aus"], mastodon: ["aus.social"] },
  { id: "ca", label: "Canada", servers: ["lemmy.ca"], words: ["canada", "canadian"], mastodon: ["mstdn.ca"] },
  { id: "uk", label: "UK", servers: ["feddit.uk"], words: ["uk", "britain", "british", "england", "scotland", "wales"], mastodon: ["mastodon.org.uk"] },
  { id: "de", label: "Germany, Austria, Switzerland", servers: ["feddit.org"], words: ["deutschland", "germany", "österreich", "austria", "schweiz", "switzerland"] },
  { id: "nl", label: "Netherlands", servers: ["feddit.nl"], words: ["nederland", "netherlands", "dutch"], mastodon: ["mastodon.nl"] },
  { id: "fr", label: "France", servers: ["jlai.lu"], words: ["france", "français", "french"] },
  { id: "it", label: "Italy", servers: ["feddit.it"], words: ["italia", "italy", "italian"] },
  { id: "dk", label: "Denmark", servers: ["feddit.dk"], words: ["danmark", "denmark", "danish"] },
  { id: "fi", label: "Finland", servers: ["sopuli.xyz"], words: ["suomi", "finland", "finnish"] },
  { id: "br", label: "Brazil", servers: ["lemmy.eco.br"], words: ["brasil", "brazil"] },
];

/** Rough topics, by words in a community's name, title and description. */
export const TOPICS: readonly { id: string; label: string; words: string[] }[] = [
  { id: "news", label: "News & politics", words: ["news", "politics", "world", "worldnews", "election", "government"] },
  { id: "tech", label: "Technology", words: ["technology", "tech", "programming", "linux", "android", "selfhosted", "privacy", "opensource", "software", "hardware", "ai"] },
  { id: "science", label: "Science", words: ["science", "space", "physics", "biology", "climate", "astronomy", "chemistry"] },
  { id: "gaming", label: "Gaming", words: ["gaming", "games", "game", "steam", "nintendo", "playstation", "xbox", "pcgaming"] },
  { id: "media", label: "Film, TV & books", words: ["movies", "movie", "film", "tv", "television", "books", "anime", "manga", "comics"] },
  { id: "music", label: "Music", words: ["music", "metal", "jazz", "hiphop", "vinyl"] },
  { id: "sport", label: "Sport", words: ["sport", "sports", "football", "soccer", "rugby", "cricket", "nba", "nfl", "f1", "formula1", "cycling"] },
  { id: "humour", label: "Humour", words: ["memes", "meme", "funny", "humor", "humour", "comics", "shitposting"] },
  { id: "life", label: "Lifestyle", words: ["food", "cooking", "recipes", "fitness", "travel", "gardening", "diy", "pets", "cats", "dogs", "parenting"] },
  { id: "ask", label: "Ask & discuss", words: ["ask", "asklemmy", "nostupidquestions", "discussion", "showerthoughts", "casualconversation"] },
];

const wordsRe = (words: readonly string[]) => new RegExp(`(^|[^\\p{L}\\p{N}])(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})($|[^\\p{L}\\p{N}])`, "iu");
const TOPIC_RES = TOPICS.map((t) => ({ ...t, re: wordsRe(t.words) }));

/** Up to two topics a community seems to be about, for a label beside it. */
export function topicsOf(c: FoundCommunity): string[] {
  // Names run words together (worldnews, pcgaming): split them on case, digits and underscores too.
  const text = `${c.name.replace(/[_-]+/g, " ")} ${c.title} ${c.description.slice(0, 300)}`;
  return TOPIC_RES.filter((t) => t.re.test(text) || t.words.includes(c.name.toLowerCase()))
    .slice(0, 2)
    .map((t) => t.label);
}

/** A topic's communities across Lemmy, from the hubs' search for its words. */
export async function topicCommunities(id: string): Promise<FoundCommunity[]> {
  const topic = TOPICS.find((t) => t.id === id);
  if (!topic) return [];
  const found = await Promise.all(topic.words.slice(0, 4).map((w) => searchCommunities(w)));
  return dedupe(found.flat()).filter((c) => topicsOf(c).includes(topic.label));
}

/** A region's communities: its servers' busiest, then others that name the place. */
export async function regionCommunities(id: string, q = ""): Promise<FoundCommunity[]> {
  const region = REGIONS.find((r) => r.id === id);
  if (!region) return [];
  const re = wordsRe(region.words);
  const local = region.servers.map((s) =>
    remoteGet<{ communities?: LCommunityView[] }>(
      s,
      q ? "/api/v3/search" : "/api/v3/community/list",
      q ? { q, type_: "Communities", listing_type: "Local", sort: "TopAll", limit: 40 } : { type_: "Local", sort: "TopMonth", limit: 40 },
    )
      .then((r) => r.communities ?? [])
      .catch(() => []),
  );
  // Elsewhere: the place's longer names (short ones like "nz" match too much as a search).
  const named = q
    ? []
    : region.words.filter((w) => w.length > 3).slice(0, 2).map((w) => searchCommunities(w).catch(() => [] as FoundCommunity[]));
  const home = merge(await Promise.all(local));
  const homeHosts = new Set(region.servers);
  const elsewhere = dedupe((await Promise.all(named)).flat()).filter(
    (c) => !homeHosts.has(c.handle.split("@")[1]!) && re.test(`${c.name.replace(/[_-]+/g, " ")} ${c.title} ${c.description.slice(0, 300)}`),
  );
  return dedupe([...home, ...elsewhere]);
}

function dedupe(list: FoundCommunity[]): FoundCommunity[] {
  const seen = new Set<string>();
  return list.filter((c) => !seen.has(c.actorId) && (seen.add(c.actorId), true));
}

/** The region nearest the browser's time zone, New Zealand when there's no telling. */
export function guessRegion(): string {
  let tz = "";
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {}
  const zones: [RegExp, string][] = [
    [/^(Pacific\/(Auckland|Chatham)|NZ)/, "nz"],
    [/^Australia\//, "au"],
    [/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal)|^Canada\//, "ca"],
    [/^Europe\/(London|Belfast)|^GB/, "uk"],
    [/^Europe\/(Berlin|Vienna|Zurich|Busingen)/, "de"],
    [/^Europe\/Amsterdam/, "nl"],
    [/^Europe\/Paris/, "fr"],
    [/^Europe\/Rome/, "it"],
    [/^Europe\/Copenhagen/, "dk"],
    [/^Europe\/Helsinki/, "fi"],
    [/^America\/(Sao_Paulo|Fortaleza|Recife|Manaus|Belem|Bahia)|^Brazil\//, "br"],
  ];
  return zones.find(([re]) => re.test(tz))?.[1] ?? "nz";
}
