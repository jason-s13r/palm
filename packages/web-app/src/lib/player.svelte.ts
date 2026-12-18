/**
 * The video player and its queue. There's one <video> element for the whole
 * app (PlayerHost), so playback carries on while you browse: on a video's own
 * page it sits at the top, full width; anywhere else it shrinks to the mini
 * player with the queue.
 */
import type { MStatus, PTVideo } from "./api.ts";

/**
 * Anything the player plays: a PeerTube video, or a video from a Mastodon,
 * Pixelfed or Lemmy post dressed as one, with its file and the page it's on.
 */
export type Playable = PTVideo & { file?: string; href?: string };

/** The page a queued video opens: its post here. */
export const pageOf = (v: Playable) => v.href ?? `/post/${v.id}`;

/** A stable id for a video that isn't PeerTube's: negative, so it never meets one that is. */
function idFor(url: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 0x01000193);
  return -((h >>> 0) + 1);
}

/** Files a <video> plays straight off: not a PeerTube embed page or a YouTube link. */
export const playableFile = (url: string | null | undefined): url is string => !!url && /\.(mp4|m4v|webm|mov|m3u8)(\?|$)/i.test(url);

/** A video attached to a Mastodon or Pixelfed post. */
export function fromAttachment(m: MStatus["media_attachments"][number], s: MStatus, href: string): Playable {
  const who = { id: 0, name: s.account.acct, displayName: s.account.display_name || s.account.username, host: s.account.acct.split("@")[1] ?? location.host, url: s.account.url };
  const text = (s.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    id: idFor(m.url),
    uuid: "",
    shortUUID: "",
    name: text.slice(0, 120) || `Video from @${s.account.acct}`,
    duration: Math.round(m.meta?.original?.duration ?? 0),
    views: 0,
    likes: s.favourites_count ?? 0,
    dislikes: 0,
    publishedAt: s.created_at,
    isLocal: !s.account.acct.includes("@"),
    thumbnailPath: m.preview_url ?? null,
    channel: who,
    account: who,
    file: m.url,
    href,
  };
}

/** A Lemmy post whose link is a video file. */
export function fromLemmyPost(
  p: { id: number; name: string; url?: string; embed_video_url?: string; thumbnail_url?: string; published: string },
  by: { name: string; display_name?: string; actor_id: string },
  href: string,
  /** A video uploaded here: its PeerTube id (the post's), so its own page's player and the queue agree. */
  peertubeId?: number,
): Playable | null {
  const file = [p.embed_video_url, p.url].find(playableFile);
  if (!file) return null;
  const who = { id: 0, name: by.name, displayName: by.display_name || by.name, host: new URL(by.actor_id).host, url: by.actor_id };
  return { id: peertubeId ?? idFor(file), uuid: "", shortUUID: "", name: p.name, duration: 0, views: 0, likes: 0, dislikes: 0, publishedAt: p.published, isLocal: false, thumbnailPath: p.thumbnail_url ?? null, channel: who, account: who, file, href };
}

const QUEUE = "palm.queue";

class Player {
  queue = $state<Playable[]>(restore());
  index = $state(-1);
  playing = $state(false);
  time = $state(0);
  showQueue = $state(false);
  current = $derived(this.queue[this.index] ?? null);
  /**
   * Where the current video plays in the page: the card it was started from.
   * While that card is on screen the video plays there; scrolled away or
   * left, it carries on in the floating player.
   */
  anchor = $state<HTMLElement | null>(null);
  anchorFor = $state<number | null>(null);
  /** The page it was started on, for "keep playing" being off. */
  from = $state(location.pathname);
  /** Set by the player: takes the video back out of a card that's going away. */
  dock: (() => void) | null = null;

  /** Plays a video in the card it was tapped in. */
  playHere(video: Playable, spot: HTMLElement) {
    this.play(video);
    this.anchor = spot;
    this.anchorFor = video.id;
  }

  /** A page showing the video that's already playing takes it in, without starting it again. */
  claim(video: Playable, spot: HTMLElement) {
    if (this.current?.id !== video.id || this.anchor === spot) return;
    this.anchor = spot;
    this.anchorFor = video.id;
    this.from = location.pathname;
  }

  /** A card that's going away gives its video back to the floating player first, so it keeps playing. */
  release(spot: HTMLElement) {
    if (this.anchor !== spot) return;
    this.dock?.();
    this.anchor = null;
    this.anchorFor = null;
  }

  /** Plays a video now, keeping the queue; it goes in after the current one if it isn't there yet. */
  play(video: Playable) {
    this.anchor = null;
    this.anchorFor = null;
    this.from = location.pathname;
    const at = this.queue.findIndex((v) => v.id === video.id);
    if (at >= 0) {
      this.queue[at] = video;
      this.index = at;
    } else {
      const where = this.index + 1;
      this.queue = [...this.queue.slice(0, where), video, ...this.queue.slice(where)];
      this.index = where;
    }
    this.persist();
  }

  enqueue(video: Playable) {
    if (this.queue.some((v) => v.id === video.id)) return;
    this.queue = [...this.queue, video];
    this.persist();
  }

  remove(id: number) {
    const at = this.queue.findIndex((v) => v.id === id);
    if (at < 0) return;
    this.queue = this.queue.filter((v) => v.id !== id);
    if (at < this.index) this.index--;
    else if (at === this.index) this.index = Math.min(this.index, this.queue.length - 1);
    this.persist();
  }

  next() {
    if (this.index < this.queue.length - 1) this.index++;
    else this.playing = false;
  }

  previous() {
    if (this.index > 0) this.index--;
  }

  close() {
    this.index = -1;
    this.playing = false;
  }

  /** Empties the queue, or just what's been played. */
  clear(played = false) {
    if (played) {
      this.queue = this.queue.slice(Math.max(this.index, 0));
      if (this.index > 0) this.index = 0;
    } else {
      this.queue = this.index >= 0 && this.queue[this.index] ? [this.queue[this.index]!] : [];
      this.index = this.queue.length ? 0 : -1;
    }
    this.persist();
  }

  persist() {
    try {
      localStorage.setItem(QUEUE, JSON.stringify(this.queue.slice(-50)));
    } catch {
      // The queue lasts this visit.
    }
  }
}

function restore(): Playable[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE) ?? "[]") as Playable[];
  } catch {
    return [];
  }
}

export const player = new Player();

/** The best thing a <video> can play for a PeerTube video: its HLS playlist, else its biggest file. */
export function sourceOf(video: Playable): { hls?: string; file?: string } {
  if (video.file) return /\.m3u8(\?|$)/i.test(video.file) ? { hls: video.file } : { file: video.file };
  const hls = video.streamingPlaylists?.[0]?.playlistUrl;
  const files = [...(video.files ?? [])].sort((a, b) => b.resolution.id - a.resolution.id);
  return { ...(hls ? { hls } : {}), ...(files[0] ? { file: files[0].fileUrl } : {}) };
}

const lengths = new Map<string, Promise<number>>();

/**
 * A video file's length, read from its header by a <video> that loads only
 * that much, for stills whose post doesn't say. Kept for the visit.
 */
export function lengthOf(url: string): Promise<number> {
  let found = lengths.get(url);
  if (!found) {
    found = new Promise<number>((resolve) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      const done = (n: number) => {
        resolve(Number.isFinite(n) ? n : 0);
        v.removeAttribute("src");
        v.load();
      };
      v.onloadedmetadata = () => done(v.duration);
      v.onerror = () => done(0);
      setTimeout(() => done(0), 15000);
      v.src = url;
    });
    lengths.set(url, found);
  }
  return found;
}

/** On a card's video area: lets the player play there, and takes the video back out when the card goes. */
export function videoSpot(node: HTMLElement) {
  return { destroy: () => player.release(node) };
}
