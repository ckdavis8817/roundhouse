/* Caches code only. API responses (PHI) are never touched, so nothing clinical lands in Cache Storage. */
const CACHE = "rh-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith((async () => {
      const c = await caches.open(CACHE), hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone());
      return res;
    })());
  } else if (e.request.mode === "navigate" && url.pathname === "/round") {
    // The rounding page's HTML has no patient data in it, so a copy is safe to keep for dead zones.
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const res = await fetch(e.request);
        if (res.ok && !res.redirected) c.put("/round", res.clone());
        return res;
      } catch { return (await c.match("/round")) ?? Response.error(); }
    })());
  }
});

self.addEventListener("push", (e) => {
  let body = "You have an update.";
  try { body = e.data.json().body; } catch {}
  e.waitUntil(self.registration.showNotification("Roundhouse", { body, icon: "/icons/192.png", tag: "rh" }));
});
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil(self.clients.openWindow("/round#questions")); });
