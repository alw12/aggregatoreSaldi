// Service worker di Saldi: notifiche push e schermata "Sei offline". In cache c'è solo quella schermata (pubblica,
// senza dati): i saldi devono essere sempre freschi e non restano sul telefono.

// Da cambiare quando cambia public/offline/, altrimenti i telefoni tengono la versione vecchia
const CACHE = "saldi-offline-v1";
const OFFLINE_PAGE = "/offline/index.html";
const OFFLINE_FILES = [OFFLINE_PAGE, "/offline/geist.woff2"];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(OFFLINE_FILES.map((url) => new Request(url, { cache: "reload" })))));
});

self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

// Sempre dalla rete. Solo se non risponde: al posto della pagina, la schermata offline (e il suo font)
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const { origin, pathname } = new URL(request.url);
  const own = origin === self.location.origin && OFFLINE_FILES.includes(pathname);
  if (request.mode !== "navigate" && !own) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(own ? pathname : OFFLINE_PAGE)) ?? Response.error()));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data && event.data.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Saldi", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(self.location.origin) && "focus" in c) return c.navigate(url).then((w) => (w || c).focus());
      return self.clients.openWindow(url);
    }),
  );
});
