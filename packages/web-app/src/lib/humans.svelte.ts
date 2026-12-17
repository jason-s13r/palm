/**
 * How far each person is from the signed-in one along human.json vouches,
 * asked of palm in batches as cards show, and kept for the visit.
 */
import { auth } from "./auth.svelte.ts";
import { humanUrl } from "./api.ts";

export interface Human {
  hops: number;
  /** The first vouch the chain goes through. */
  via: string | null;
}

const BATCH = 40;

class Humans {
  known = $state<Record<string, Human | null>>({});
  #account: string | null = null;
  #queue = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | null = null;

  /** What palm said about this address, asking for it if it hasn't yet. */
  of(url: string | null | undefined): Human | null {
    const key = url ? humanUrl(url) : null;
    if (!key || !auth.current) return null;
    // Read inside a render: state changes wait for a microtask.
    if (this.#account !== auth.current.id) {
      this.#account = auth.current.id;
      // Read it anyway, so this render runs again once it's cleared.
      void this.known;
      queueMicrotask(() => this.forget());
      return null;
    }
    if (key in this.known) return this.known[key] ?? null;
    this.#queue.add(key);
    this.#timer ??= setTimeout(() => void this.#flush(), 60);
    return null;
  }

  /** After a vouch changes, everything may have moved. */
  forget() {
    this.#account = auth.current?.id ?? null;
    this.known = {};
  }

  async #flush() {
    this.#timer = null;
    const urls = [...this.#queue].slice(0, BATCH);
    for (const u of urls) this.#queue.delete(u);
    if (this.#queue.size) this.#timer = setTimeout(() => void this.#flush(), 0);
    const token = auth.current?.token;
    if (!urls.length || !token) return;
    // Marked asked straight away, so a re-render doesn't ask twice.
    this.known = { ...this.known, ...Object.fromEntries(urls.map((u) => [u, null])) };
    const query = urls.map((u) => `url=${encodeURIComponent(u)}`).join("&");
    try {
      const res = await fetch(`/api/palm/v1/humans?${query}`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const body = (await res.json()) as { humans: Record<string, Human | null>; partial: boolean };
      this.known = { ...this.known, ...body.humans };
      // Some chains ran past what palm reads in one go; ask again shortly for those unresolved.
      if (body.partial) {
        const retry = urls.filter((u) => !body.humans[u]);
        setTimeout(() => {
          const next = { ...this.known };
          for (const u of retry) delete next[u];
          this.known = next;
        }, 5000);
      }
    } catch {
      // Offline or refused: no badges this visit.
    }
  }
}

export const humans = new Humans();

/** Lemmy gives palm's own people as /users/name; their human.json covers /@name. */
export function personUrl(actorId: string, domain: string): string {
  const m = /^https:\/\/([^/]+)\/users\/([^/]+)$/.exec(actorId);
  return m && m[1] === domain ? `https://${domain}/@${m[2]}` : actorId;
}
