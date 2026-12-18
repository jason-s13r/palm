/**
 * Push notifications in the browser, through palm's Mastodon push API: the
 * service worker at /sw.js shows them. Chat messages come with their own
 * alert ("palm.chat"). On iPhone and iPad, browsers allow push only to the app
 * once it's added to the Home Screen.
 */
import { auth } from "./auth.svelte.ts";

const ALERTS = { mention: true, follow: true, follow_request: true, favourite: true, reblog: true, poll: true, "palm.chat": true };

const supported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const b64ToBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: { authorization: `Bearer ${auth.current?.token ?? ""}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : null,
  });
  return res;
}

class Push {
  /** off, on, denied (the browser said no), unsupported, or needs-install (iOS outside the Home Screen). */
  state = $state<"off" | "on" | "denied" | "unsupported" | "needs-install">("off");
  busy = $state(false);

  async check() {
    if (!supported()) {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone = (navigator as Navigator & { standalone?: boolean }).standalone || matchMedia("(display-mode: standalone)").matches;
      this.state = ios && !standalone ? "needs-install" : "unsupported";
      return;
    }
    if (Notification.permission === "denied") return void (this.state = "denied");
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    const server = sub && auth.current ? await api("GET", "/api/v1/push/subscription") : null;
    this.state = sub && server?.ok ? "on" : "off";
  }

  async enable() {
    if (!supported() || !auth.current) return;
    this.busy = true;
    try {
      if ((await Notification.requestPermission()) !== "granted") return void (this.state = "denied");
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const instance = (await (await fetch("/api/v1/instance")).json()) as { configuration?: { vapid?: { public_key?: string } } };
      const key = instance.configuration?.vapid?.public_key;
      if (!key) throw new Error("This server doesn't send push notifications");
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await api("POST", "/api/v1/push/subscription", { subscription: { endpoint: json.endpoint, keys: json.keys, standard: true }, data: { alerts: ALERTS, policy: "all" } });
      this.state = res.ok ? "on" : "off";
    } finally {
      this.busy = false;
    }
  }

  async disable() {
    this.busy = true;
    try {
      await api("DELETE", "/api/v1/push/subscription").catch(() => undefined);
      const reg = await navigator.serviceWorker?.getRegistration("/");
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
      this.state = "off";
    } finally {
      this.busy = false;
    }
  }
}

export const push = new Push();
