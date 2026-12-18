/* Credalti staff phone alerts (docs/CONTROL.md, "Phone alerts").
 *
 * Registered only from /equipo/alertas, scoped to /equipo/, and only when a
 * member turns phone alerts on. A push carries no payload: on a push this
 * worker asks the app for the member's new alerts, with the member's own
 * session, and shows them. Nothing about a lead or a client goes through the
 * push service. It caches nothing and intercepts no request. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// A stable notification tag replaces a previous display if its acknowledgment
// was lost. Serialize overlapping wake-ups in this worker to avoid duplicate UI.
let draining;
self.addEventListener("push", (event) => {
  draining = (draining || Promise.resolve()).then(showPending, showPending);
  event.waitUntil(draining);
});

async function showPending() {
  let after = null;
  // Bound the work of one event. A later sweep wakes any remaining backlog.
  for (let page = 0; page < 10; page++) {
    const suffix = after ? "&after=" + encodeURIComponent(after) : "";
    const response = await fetch("/api/staff/alerts?pending=1" + suffix, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) return;
    const { alerts, next } = await response.json();
    const shown = [];
    for (const alert of alerts) {
      try {
        await self.registration.showNotification(alert.title, {
          body: alert.body || "",
          tag: alert.id,
          data: { url: typeof alert.url === "string" && alert.url.startsWith("/equipo") ? alert.url : "/equipo/control" },
          icon: "/brand/icons/icon-192.png",
        });
        shown.push(alert.id);
      } catch (_) {
        // Leave this alert pending without blocking the rest.
      }
    }
    if (shown.length) {
      const ack = await fetch("/api/staff/alerts", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "shown", ids: shown }),
      });
      if (!ack.ok) return;
    }
    if (!next || next === after) return;
    after = next;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/equipo/control";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.includes("/equipo") && "focus" in client) {
          await client.navigate(url).catch(() => undefined);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
