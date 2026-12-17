/** Appearance and feed settings, kept per browser. Appearance is applied to <html> as data attributes. */

export type Density = "roomy" | "default" | "compact";
export type Theme = "auto" | "light" | "dark";
/** Where the Home feed draws from. */
/**
 * How far the Home feed reaches: who you follow; this server; this server and
 * the servers of everyone you follow; this server and the busiest servers
 * palm has heard from.
 */
export type Scope = "following" | "local" | "servers" | "seen";
export const SCOPES: readonly Scope[] = ["following", "local", "servers", "seen"];
export const scopeLabel = (scope: Scope, domain: string) =>
  ({ following: "Following", local: domain, servers: "Nearby servers", seen: "Wider fediverse" })[scope];
/** The kinds of post the Home feed shows. */
export type Kind = "posts" | "photos" | "communities" | "videos";
export const KINDS: readonly Kind[] = ["posts", "photos", "communities", "videos"];
/** How the Home feed is ordered, across every kind at once. */
export type Sort = "hot" | "new" | "active" | "top-day" | "top-week" | "top-month" | "comments";
export const SORTS: readonly Sort[] = ["hot", "new", "active", "top-day", "top-week", "top-month", "comments"];

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function readString(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function readKinds(): Kind[] {
  try {
    const v = JSON.parse(localStorage.getItem("palm.kinds") ?? "null") as unknown;
    if (Array.isArray(v)) {
      const kinds = v.filter((k): k is Kind => KINDS.includes(k as Kind));
      if (kinds.length) return kinds;
    }
  } catch {
    // Falls through to everything.
  }
  return [...KINDS];
}

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing: the choice lasts this visit.
  }
};

class Prefs {
  density = $state<Density>(read("palm.density", ["roomy", "default", "compact"] as const, "default"));
  theme = $state<Theme>(read("palm.theme", ["auto", "light", "dark"] as const, "light"));
  keepPlaying = $state(read("palm.keepPlaying", ["on", "off"] as const, "on") === "on");
  scope = $state<Scope>(read("palm.scope", SCOPES, "following"));
  kinds = $state<Kind[]>(readKinds());
  sort = $state<Sort>(read("palm.sort", SORTS, "new"));
  /** A Mastodon list the Home feed shows instead of a scope, or "" for none. */
  list = $state<string>(readString("palm.list"));

  setList(id: string) {
    this.list = id;
    write("palm.list", id);
  }
  replies = $state(read("palm.replies", ["on", "off"] as const, "off") === "on");

  set<K extends "density" | "theme" | "scope" | "sort">(key: K, value: this[K]) {
    this[key] = value;
    write(`palm.${key}`, value as string);
    apply();
  }

  setKeepPlaying(on: boolean) {
    this.keepPlaying = on;
    write("palm.keepPlaying", on ? "on" : "off");
  }

  setReplies(on: boolean) {
    this.replies = on;
    write("palm.replies", on ? "on" : "off");
  }

  /** Turns a kind on or off; at least one stays on. */
  toggleKind(kind: Kind) {
    const next = this.kinds.includes(kind) ? this.kinds.filter((k) => k !== kind) : [...this.kinds, kind];
    this.kinds = next.length ? KINDS.filter((k) => next.includes(k)) : [kind];
    write("palm.kinds", JSON.stringify(this.kinds));
  }

  /** Just this kind, or everything again if it's already the only one. */
  onlyKind(kind: Kind) {
    this.kinds = this.kinds.length === 1 && this.kinds[0] === kind ? [...KINDS] : [kind];
    write("palm.kinds", JSON.stringify(this.kinds));
  }
}

export const prefs = new Prefs();

export function apply() {
  const root = document.documentElement;
  root.dataset.density = prefs.density;
  root.dataset.theme = prefs.theme;
}
