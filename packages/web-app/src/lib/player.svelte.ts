/**
 * The video player and its queue. There's one <video> element for the whole
 * app (PlayerHost), so playback carries on while you browse: on a video's own
 * page it sits at the top, full width; anywhere else it shrinks to the mini
 * player with the queue.
 */
import type { PTVideo } from "./api.ts";

const QUEUE = "palm.queue";

class Player {
  queue = $state<PTVideo[]>(restore());
  index = $state(-1);
  playing = $state(false);
  time = $state(0);
  showQueue = $state(false);
  current = $derived(this.queue[this.index] ?? null);

  /** Plays a video now, keeping the queue; it goes in after the current one if it isn't there yet. */
  play(video: PTVideo) {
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

  enqueue(video: PTVideo) {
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

  persist() {
    try {
      localStorage.setItem(QUEUE, JSON.stringify(this.queue.slice(-50)));
    } catch {
      // The queue lasts this visit.
    }
  }
}

function restore(): PTVideo[] {
  try {
    return JSON.parse(localStorage.getItem(QUEUE) ?? "[]") as PTVideo[];
  } catch {
    return [];
  }
}

export const player = new Player();

/** The best thing a <video> can play for a PeerTube video: its HLS playlist, else its biggest file. */
export function sourceOf(video: PTVideo): { hls?: string; file?: string } {
  const hls = video.streamingPlaylists?.[0]?.playlistUrl;
  const files = [...(video.files ?? [])].sort((a, b) => b.resolution.id - a.resolution.id);
  return { ...(hls ? { hls } : {}), ...(files[0] ? { file: files[0].fileUrl } : {}) };
}
