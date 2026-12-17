/**
 * The Home feed's one ordering across kinds. Every source (Mastodon's
 * timeline, Lemmy's posts, PeerTube's videos) is read newest first, and an
 * item is placed only once every source has been read back past it, so a
 * quiet source can't push old posts above new ones. Ranked sorts order each
 * newly complete stretch; "Load more" reads further back and adds the next.
 */
import type { Sort } from "./prefs.svelte.ts";

export interface Ranked {
  /** When it was posted, in ms. */
  at: number;
  /** Likes, boosts and votes, scaled alike across kinds. */
  points: number;
  comments: number;
  /** When it last had a comment, in ms, where the source says. */
  active?: number | null;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The oldest a ranked sort looks; past this, "Load more" has nothing to add. */
export function windowStart(sort: Sort, now = Date.now()): number {
  switch (sort) {
    case "top-day":
      return now - DAY;
    case "top-week":
    case "comments":
      return now - 7 * DAY;
    case "top-month":
      return now - 30 * DAY;
    default:
      return -Infinity;
  }
}

/** Lemmy's hot rank: points lift a post, age pulls it down. */
const hot = (r: Ranked, now: number) => Math.log10(Math.max(1, 3 + r.points + r.comments)) / Math.pow((now - r.at) / HOUR + 2, 1.8);

/** Orders one complete stretch of the feed. */
export function rank<T extends Ranked>(items: T[], sort: Sort, now = Date.now()): T[] {
  const by = (f: (r: T) => number) => [...items].sort((a, b) => f(b) - f(a) || b.at - a.at);
  switch (sort) {
    case "new":
      return by((r) => r.at);
    case "hot":
      return by((r) => hot(r, now));
    case "active":
      return by((r) => hot({ ...r, at: Math.max(r.at, r.active ?? r.at) }, now));
    case "comments":
      return by((r) => r.comments);
    default:
      return by((r) => r.points + r.comments);
  }
}

export const SORT_LABELS: Record<Sort, string> = {
  hot: "Hot",
  new: "New",
  active: "Active",
  "top-day": "Top today",
  "top-week": "Top this week",
  "top-month": "Top this month",
  comments: "Most comments",
};
