/** Whether there are notifications newer than the last ones looked at, checked every couple of minutes. */
import { mastodon } from "./api.ts";
import { auth } from "./auth.svelte.ts";

const SEEN = "palm.notificationsSeen";

/** Notification ids are numbers as strings; compare them as numbers of any size. */
const newer = (a: string, b: string) => a.length !== b.length ? a.length > b.length : a > b;

class Alerts {
  unread = $state(false);
  private latest = "";

  async check() {
    if (!auth.current) {
      this.unread = false;
      return;
    }
    try {
      const [top] = await mastodon.notifications();
      this.latest = top?.id ?? "";
      const seen = localStorage.getItem(`${SEEN}.${auth.current.id}`) ?? "";
      this.unread = !!this.latest && newer(this.latest, seen);
    } catch {
      // Checked again later.
    }
  }

  markSeen(id?: string) {
    if (!auth.current) return;
    const latest = id ?? this.latest;
    if (latest) localStorage.setItem(`${SEEN}.${auth.current.id}`, latest);
    this.unread = false;
  }
}

export const alerts = new Alerts();

let started = false;
export function watchAlerts() {
  if (started) return;
  started = true;
  void alerts.check();
  setInterval(() => document.visibilityState === "visible" && void alerts.check(), 120_000);
}
