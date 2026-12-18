// palm's service worker: shows push notifications (palm's Mastodon push,
// with chat's own type) and opens the right page when one is tapped.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "palm", body: event.data ? event.data.text() : "" };
  }
  const url = typeof data.url === "string" ? data.url : "/notifications";
  event.waitUntil(
    (async () => {
      // Someone already looking at that chat doesn't need telling.
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      if (open.some((c) => c.visibilityState === "visible" && new URL(c.url).pathname.startsWith(url.split("?")[0]))) return;
      await self.registration.showNotification(data.title || "palm", {
        body: data.body || "",
        icon: data.icon || "/palm/avatar.png",
        badge: "/palm/avatar.png",
        tag: data.tag || undefined,
        data: { url },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of open) {
        if (new URL(c.url).origin === self.location.origin && "focus" in c) {
          await c.focus();
          if ("navigate" in c) await c.navigate(url);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
