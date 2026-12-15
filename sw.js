// Service worker d'Ops : coque applicative hors ligne.
const CACHE = "ops-v28";
const CDN = "https://cdn.jsdelivr.net/npm/";
const V = "@2.120.0/+esm";
const CDN_URLS = [
  `${CDN}@supabase/supabase-js${V}`,
  `${CDN}@supabase/functions-js${V}`,
  `${CDN}@supabase/postgrest-js${V}`,
  `${CDN}@supabase/realtime-js${V}`,
  `${CDN}@supabase/storage-js${V}`,
  `${CDN}@supabase/auth-js${V}`,
];
const APP_FILES = [
  "./", "./index.html", "./styles.css", "./manifest.webmanifest",
  "./js/app.js", "./js/model.js", "./js/store.js", "./js/config.js",
  "./js/dom.js", "./js/dialog.js", "./js/theme.js", "./js/barre.js", "./js/apparence.js", "./js/parametres.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Un fichier introuvable ne doit pas empêcher l'installation.
    await Promise.allSettled([...APP_FILES, ...CDN_URLS].map((u) => cache.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if ((k.startsWith("carnet-") || k.startsWith("opsy-") || k.startsWith("ops-")) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith(".supabase.co")) return; // jamais de cache : réseau direct

  if (url.origin === "https://cdn.jsdelivr.net") {
    // URLs versionnées donc immuables : cache d'abord.
    event.respondWith((async () => {
      const cached = await caches.match(req);
      if (cached) return cached;
      const res = await fetch(req);
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
      return res;
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    // Fichiers de l'appli : réseau d'abord, cache en secours.
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: "no-cache" });
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
        return res;
      } catch (e) {
        const cached = await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === "navigate") { const shell = await caches.match("./index.html"); if (shell) return shell; }
        throw e;
      }
    })());
  }
});
