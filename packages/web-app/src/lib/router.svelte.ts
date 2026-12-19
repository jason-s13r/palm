import { auth } from "./auth.svelte.ts";
/**
 * A small router over the History API. Links are ordinary <a href>s; clicks on
 * palm's own app routes are caught and handled here, so the page (and any
 * playing video) stays put. Anything else (APIs, uploads, other sites) loads
 * as normal.
 */

/** The admin area's pages, at /admin/{page} (overview at /admin). */
export const ADMIN_PAGES = ["overview", "people", "communities", "invites", "reports", "moderation", "servers", "video"] as const;
export type AdminPage = (typeof ADMIN_PAGES)[number];

export type Route =
  | { name: "home"; preset?: "local" | "communities" }
  | { name: "explore" }
  | { name: "videos" }
  | { name: "me" }
  | { name: "status"; acct: string; id: string }
  | { name: "post"; id: string }
  | { name: "comment"; id: string }
  | { name: "profile"; acct: string }
  | { name: "people"; acct: string; list: "followers" | "following" }
  | { name: "vouches"; acct: string; list: "vouches" | "vouched-by" }
  | { name: "communities" }
  | { name: "tag"; tag: string }
  | { name: "resolve"; url: string }
  | { name: "server"; domain: string }
  | { name: "serverAbout"; domain: string }
  | { name: "creator" }
  | { name: "lists" }
  | { name: "blocks" }
  | { name: "votes" }
  | { name: "admin"; page: AdminPage }
  | { name: "peertubeServers" }
  | { name: "community"; name_: string }
  | { name: "compose" }
  | { name: "notifications" }
  | { name: "search"; q: string }
  | { name: "saved" }
  | { name: "about" }
  | { name: "settings"; section: string }
  | { name: "login" }
  | { name: "join"; code: string }
  | { name: "callback" }
  | { name: "chat"; server?: string; channel?: string; dm?: string; group?: string }
  | { name: "chatInvite"; code: string }
  | { name: "chatServerUuid"; uuid: string }
  | { name: "notfound" };

/** Paths the Mastodon apps open in a browser, and the settings section each means. */
const SETTINGS_ALIASES: Record<string, string> = {
  "/settings/profile": "profile",
  "/settings/preferences": "appearance",
  "/settings/preferences/appearance": "appearance",
  "/settings/preferences/other": "appearance",
  "/auth/edit": "account",
  "/filters": "account",
  "/settings": "",
};

export function match(path: string, search = ""): Route {
  const p = decodeURIComponent(path.replace(/\/+$/, "") || "/");
  if (p === "/" || p === "/home") return { name: "home" };
  // Older links: the feed with that source or kind picked.
  if (p === "/local") return { name: "home", preset: "local" };
  if (p === "/forums") return { name: "home", preset: "communities" };
  if (p === "/explore") return { name: "explore" };
  if (p === "/videos") return { name: "videos" };
  if (p === "/me") return { name: "me" };
  if (p === "/compose") return { name: "compose" };
  if (p === "/notifications") return { name: "notifications" };
  if (p === "/saved") return { name: "saved" };
  if (p === "/communities") return { name: "communities" };
  if (p === "/creator") return { name: "creator" };
  if (p === "/lists") return { name: "lists" };
  if (p === "/blocks") return { name: "blocks" };
  if (p === "/votes") return { name: "votes" };
  const admin = /^\/admin(?:\/([a-z-]+))?$/.exec(p);
  if (admin) return { name: "admin", page: ADMIN_PAGES.includes(admin[1] as AdminPage) ? (admin[1] as AdminPage) : "overview" };
  if (p === "/peertube-servers") return { name: "peertubeServers" };
  if (p === "/resolve") return { name: "resolve", url: new URLSearchParams(search).get("url") ?? "" };
  if (p === "/about") return { name: "about" };
  if (p === "/search") return { name: "search", q: new URLSearchParams(search).get("q") ?? "" };
  if (p === "/login") return { name: "login" };
  const join = /^\/join\/([a-z0-9]{6,40})\/?$/i.exec(p);
  if (join) return { name: "join", code: join[1]!.toLowerCase() };
  if (p === "/login/callback") return { name: "callback" };
  if (p in SETTINGS_ALIASES) return { name: "settings", section: SETTINGS_ALIASES[p]! };
  let m = /^\/settings\/([a-z-]+)$/.exec(p);
  if (m) return { name: "settings", section: m[1]! };
  m = /^\/@([^/]+)\/(\d+)$/.exec(p);
  if (m) return { name: "status", acct: m[1]!, id: m[2]! };
  m = /^\/@([^/]+)\/(vouches|vouched-by)$/.exec(p);
  if (m) return { name: "vouches", acct: m[1]!, list: m[2] as "vouches" | "vouched-by" };
  m = /^\/@([^/]+)\/(followers|following)$/.exec(p);
  if (m) return { name: "people", acct: m[1]!, list: m[2] as "followers" | "following" };
  m = /^\/@([^/]+)$/.exec(p);
  if (m) return { name: "profile", acct: m[1]! };
  m = /^\/tags\/([^/]+)$/.exec(p);
  if (m) return { name: "tag", tag: m[1]! };
  if (p === "/chat") return { name: "chat" };
  // /invite/CODE is the form Harmony reads as an invite link; /chat/invite/CODE the older one.
  m = /^(?:\/chat)?\/invite\/([A-Za-z0-9_-]+)$/.exec(p);
  if (m) return { name: "chatInvite", code: m[1]! };
  // A direct conversation with several people, or a new one.
  m = /^\/chat\/dm\/(?:c\/(\d+)|(new))$/.exec(p);
  if (m) return { name: "chat", group: m[1] ?? m[2]! };
  m = /^\/chat\/dm\/(\d+)$/.exec(p);
  if (m) return { name: "chat", dm: m[1]! };
  // /chat/{server}/{channel}, with the server's and channel's names after them to read (ignored).
  m = /^\/chat\/(\d+)(?:\/(\d+))?(?:\/[^/]*){0,2}$/.exec(p);
  if (m) return m[2] ? { name: "chat", server: m[1]!, channel: m[2] } : { name: "chat", server: m[1]! };
  // A chat server's address (its Group's ID) opens it in Chat.
  m = /^\/servers\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(p);
  if (m) return { name: "chatServerUuid", uuid: m[1]!.toLowerCase() };
  m = /^\/servers\/([a-z0-9.-]+)\/about$/i.exec(p);
  if (m) return { name: "serverAbout", domain: m[1]!.toLowerCase() };
  m = /^\/servers\/([a-z0-9.-]+)$/i.exec(p);
  if (m) return { name: "server", domain: m[1]!.toLowerCase() };
  m = /^\/post\/(\d+)$/.exec(p);
  if (m) return { name: "post", id: m[1]! };
  m = /^\/comment\/(\d+)$/.exec(p);
  if (m) return { name: "comment", id: m[1]! };
  m = /^\/c\/([^/]+)$/.exec(p);
  if (m) return { name: "community", name_: m[1]! };
  return { name: "notfound" };
}

const depthOf = (state: unknown) => (state && typeof state === "object" && "depth" in state && typeof state.depth === "number" ? state.depth : 0);

class Router {
  path = $state(location.pathname);
  search = $state(location.search);
  route = $derived(match(this.path, this.search));
  /** How many pages into the app this one is: 0 for the page it was opened on, where Back has nothing of the app's to go to. */
  depth = $state(depthOf(history.state));

  go(href: string, replace = false) {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin) {
      location.href = url.href;
      return;
    }
    if (replace) history.replaceState({ depth: this.depth }, "", url.pathname + url.search);
    else history.pushState({ depth: ++this.depth }, "", url.pathname + url.search);
    this.path = url.pathname;
    this.search = url.search;
    if (!replace) window.scrollTo(0, 0);
  }
}

export const router = new Router();

/** Paths that aren't app pages, even on palm's own origin. */
const NOT_APP = /^\/(api|oauth|pictrs|proxy|_palm|palm|static|lazy-static|users|objects|inbox|nodeinfo|\.well-known|videos\/(watch|embed)|w\/)/;

/**
 * Where a link to another fediverse server's page opens in palm, or null when
 * it doesn't look like one. It's fetched in through /resolve, which offers
 * the link itself if palm can't.
 */
export function fediversePath(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href, location.href);
  } catch {
    return null;
  }
  if (url.origin === location.origin || !/^https:$/.test(url.protocol)) return null;
  // Big sites with the same kinds of paths that aren't on the fediverse.
  if (/(^|\.)(reddit\.com|youtube\.com|youtu\.be|github\.com|x\.com|twitter\.com|facebook\.com|instagram\.com|medium\.com|tumblr\.com|wikipedia\.org)$/.test(url.hostname)) return null;
  const p = url.pathname.replace(/\/$/, "");
  // People (/u/name, /@name), communities and magazines (/c/name, /m/name),
  // and posts, comments, statuses and videos, by the URL their server gives them.
  if (
    /^\/(u|c|m)\/[A-Za-z0-9_.-]+$/.test(p) ||
    /^\/@[A-Za-z0-9_.-]+$/.test(p) ||
    /^\/(post|comment)\/\d+$/.test(p) ||
    /^\/@[A-Za-z0-9_.-]+\/\d+$/.test(p) ||
    /^\/users\/[^/]+\/statuses\/\d+$/.test(p) ||
    /^\/notes\/[a-z0-9]+$/.test(p) ||
    /^\/p\/[^/]+\/\d+$/.test(p) ||
    /^\/(w|videos\/watch)\/[A-Za-z0-9-]+$/.test(p) ||
    /^\/m\/[^/]+\/t\/\d+/.test(p)
  )
    return `/resolve?url=${encodeURIComponent(url.href)}`;
  return null;
}

export function startRouter() {
  addEventListener("popstate", () => {
    router.path = location.pathname;
    router.search = location.search;
    router.depth = depthOf(history.state);
  });
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest?.("a");
    // A link in a post's text to something on another fediverse server opens here.
    const fedi = link && link.dataset.external === undefined && link.closest(".content, .text") ? fediversePath(link.href) : null;
    if (fedi) {
      event.preventDefault();
      return router.go(fedi);
    }
    if (!link || link.target || link.hasAttribute("download") || link.dataset.external !== undefined) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || NOT_APP.test(url.pathname)) return;
    if (match(url.pathname).name === "notfound") return;
    event.preventDefault();
    // data-replace: tabs within one page, which Back should step over.
    router.go(url.pathname + url.search, link.dataset.replace !== undefined);
  });
}

/** The tabs' own pages, which have nothing above them to go back to. */
const TOP = new Set<Route["name"]>(["home", "explore", "videos", "me", "login", "join", "callback", "notfound"]);

/** Where Back goes on a page opened straight from a link: the page it sits under. */
export function parentOf(route: Route): string | null {
  if (TOP.has(route.name)) return null;
  switch (route.name) {
    case "people":
    case "vouches":
      return `/@${route.acct}`;
    case "status":
      return `/@${route.acct}`;
    case "serverAbout":
      return `/servers/${route.domain}`;
    case "chat":
      return route.server || route.dm ? "/chat" : null;
    case "chatInvite":
    case "chatServerUuid":
      return "/chat";
    case "server":
    case "peertubeServers":
    case "communities":
      return "/explore";
    // Settings and Admin are lists of screens: a screen's Back is its list.
    case "settings":
      if (route.section) return "/settings";
      return auth.current ? `/@${auth.current.acct}` : "/me";
    case "admin":
      if (route.page !== "overview") return "/admin";
      return auth.current ? `/@${auth.current.acct}` : "/me";
    case "lists":
    case "blocks":
    case "votes":
    case "creator":
      return "/settings";
    case "saved":
      return auth.current ? `/@${auth.current.acct}` : "/me";
    default:
      return "/";
  }
}

export function back() {
  const parent = parentOf(router.route);
  if (router.depth > 0) history.back();
  else if (parent) router.go(parent, true);
}
