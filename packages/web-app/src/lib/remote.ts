/**
 * Other servers' own public timelines, for feeds that reach past this one.
 * The browser asks each server directly; when its CORS rules say no, palm
 * fetches the same public page for it (/api/palm/v1/remote). What comes back
 * is made to read as if palm served it: handles get their server, and
 * PeerTube's relative paths become full addresses. Acting on any of it (a
 * vote, a reply) first brings it into palm by its address.
 */
import { auth } from "./auth.svelte.ts";
import { lemmy, mastodon, type LPostView, type MAccount, type MStatus, type PTVideo } from "./api.ts";
import { router } from "./router.svelte.ts";

export interface Server {
  domain: string;
  software: string | null;
  apis: ("mastodon" | "lemmy" | "peertube")[];
  /** False when palm hasn't read its nodeinfo yet. */
  checked?: boolean;
}

async function palmGet<T>(path: string, query: Record<string, string>): Promise<T> {
  const url = new URL(path, location.origin);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: auth.current ? { authorization: `Bearer ${auth.current.token}` } : {} });
  if (!res.ok) throw new Error(`palm answered ${res.status}`);
  return (await res.json()) as T;
}

export const servers = (scope: "following" | "seen") => palmGet<{ servers: Server[] }>("/api/palm/v1/servers", { scope }).then((x) => x.servers);
export const server = (domain: string) => palmGet<{ servers: Server[] }>("/api/palm/v1/servers", { domain }).then((x) => x.servers[0] ?? null);

/** Servers whose CORS rules refused the browser this visit; palm reads those. */
const viaPalm = new Set<string>();

/** One page of another server's public API. */
export async function remoteGet<T>(domain: string, path: string, query: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(`https://${domain}${path}`);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  if (!viaPalm.has(domain)) {
    try {
      const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(6000) });
      if (res.ok) return (await res.json()) as T;
      if (res.status !== 0) throw new Error(`${domain} answered ${res.status}`);
    } catch (e) {
      // A CORS refusal shows as a network error; anything else is the server's answer.
      if (e instanceof Error && /answered/.test(e.message)) throw e;
      viaPalm.add(domain);
    }
  }
  return palmGet<T>("/api/palm/v1/remote", { url: url.toString() });
}

const withHost = (acct: string, domain: string) => (acct.includes("@") ? acct : `${acct}@${domain}`);

/** A status from another server's API, with its handles made whole. */
export function fromMastodon(s: MStatus, domain: string): MStatus {
  const fix = (x: MStatus): MStatus => ({
    ...x,
    account: { ...x.account, acct: withHost(x.account.acct, domain) },
    ...(x.mentions ? { mentions: x.mentions.map((m) => ({ ...m, acct: withHost(m.acct, domain) })) } : {}),
  });
  return { ...fix(s), ...(s.reblog ? { reblog: fix(s.reblog) } : {}) };
}

/** A Lemmy post from another server: nothing in it is local here. */
export const fromLemmy = (v: LPostView): LPostView => ({ ...v, creator: { ...v.creator, local: false }, community: { ...v.community, local: false } });

function absolute<T extends string | null | undefined>(path: T, domain: string): T {
  return (path && path.startsWith("/") ? `https://${domain}${path}` : path) as T;
}

/** A PeerTube video from another server, with full addresses. */
export function fromPeerTube(v: PTVideo, domain: string): PTVideo {
  return {
    ...v,
    isLocal: false,
    thumbnailPath: absolute(v.thumbnailPath, domain),
    ...(v.previewPath !== undefined ? { previewPath: absolute(v.previewPath, domain) } : {}),
    channel: { ...v.channel, host: v.channel.host || domain, ...(v.channel.avatars ? { avatars: v.channel.avatars.map((a) => ({ ...a, path: absolute(a.path, domain) })) } : {}) },
  };
}

/** Where palm shows something it may not hold yet: it's fetched on the way. */
export const resolveHref = (url: string) => `/resolve?url=${encodeURIComponent(url)}`;

/** Brings another server's status into palm, for voting, replying and so on. */
export async function localStatus(s: MStatus): Promise<MStatus | null> {
  const { statuses } = await mastodon.search(s.uri ?? s.url ?? "");
  return statuses[0] ?? null;
}

export async function localPost(v: LPostView): Promise<LPostView | null> {
  return (await lemmy.resolve(v.post.ap_id).catch(() => ({ post: undefined }))).post ?? null;
}

/** Opens what an address points at, fetched into palm first. */
export async function openResolved(url: string): Promise<boolean> {
  const [m, l] = await Promise.all([mastodon.search(url).catch(() => null), lemmy.resolve(url).catch(() => null)]);
  const status = m?.statuses[0];
  const account = m?.accounts[0];
  const to = l?.post
    ? `/post/${l.post.post.id}`
    : l?.comment
      ? `/comment/${l.comment.comment.id}`
    : l?.community
      ? `/c/${l.community.community.name}@${new URL(l.community.community.actor_id).host}`
      : status
        ? `/@${status.account.acct}/${status.id}`
        : account
          ? `/@${account.acct}`
          : null;
  if (to) router.go(to, true);
  return to !== null;
}

/**
 * Someone from another server, as their own server's Mastodon API tells it:
 * palm only knows the followers it has met, and counts its server shares.
 * Null when that server has no Mastodon API or keeps them private.
 */
export async function homeAccount(acct: string): Promise<{ account: MAccount; domain: string } | null> {
  const [username, domain] = acct.replace(/^@/, "").split("@");
  if (!username || !domain) return null;
  try {
    const account = await remoteGet<MAccount>(domain, "/api/v1/accounts/lookup", { acct: username });
    return account?.id ? { account: { ...account, acct: withHost(account.acct, domain) }, domain } : null;
  } catch {
    return null;
  }
}

/** The first page of someone's followers or following, from their own server. */
export async function homePeople(domain: string, id: string, list: "followers" | "following"): Promise<MAccount[]> {
  const people = await remoteGet<MAccount[]>(domain, `/api/v1/accounts/${id}/${list}`, { limit: 40 });
  return Array.isArray(people) ? people.map((p) => ({ ...p, acct: withHost(p.acct, domain) })) : [];
}
