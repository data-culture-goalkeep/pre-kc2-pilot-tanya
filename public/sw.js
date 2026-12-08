const CACHE_VERSION = "hfh-offline-v2";
const SHELL_URL = "/offline";
const LOGO_URL = "/happy-feet-home-logo.png";

function isStaticAsset(url) {
  return url.origin === self.location.origin &&
    url.pathname.startsWith("/_next/static/") &&
    !url.username && !url.password &&
    [...url.searchParams.keys()].every((key) => key === "dpl");
}

async function fetchPublic(url) {
  const response = await fetch(url, { credentials: "omit", cache: "no-store", redirect: "error" });
  if (response.status !== 200) throw new Error("Offline asset unavailable.");
  return response;
}

async function cachePublicAsset(cache, url) {
  const response = await fetchPublic(url);
  if ((response.headers.get("content-type") || "").includes("text/html")) {
    throw new Error("Unexpected HTML for an offline asset.");
  }
  await cache.put(url, response);
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    const shell = await fetchPublic(SHELL_URL);
    if (!(shell.headers.get("content-type") || "").includes("text/html")) {
      throw new Error("Offline shell is not HTML.");
    }
    const html = await shell.clone().text();
    const assets = new Set([LOGO_URL]);
    for (const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
      const url = new URL(match[1].replace(/&amp;/g, "&"), self.location.origin);
      if (isStaticAsset(url)) assets.add(url.href);
    }
    if (assets.size === 1) throw new Error("Offline shell has no static assets.");
    await Promise.all([...assets].map((url) => cachePublicAsset(cache, url)));
    await cache.put(SHELL_URL, shell);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE_VERSION).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function staticResponse(url) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(url);
  if (cached) return cached;
  const response = await fetchPublic(url);
  if (!(response.headers.get("content-type") || "").includes("text/html")) {
    await cache.put(url, response.clone());
  }
  return response;
}

async function navigationResponse(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const shell = await caches.match(SHELL_URL, { cacheName: CACHE_VERSION });
    if (shell) return shell;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("authorization")) return;

  // Authentication, API and recovery routes always bypass the worker.
  if (/^\/(?:api|auth|login|reset-password)(?:\/|$)/.test(url.pathname)) return;

  if (isStaticAsset(url) || (url.pathname === LOGO_URL && !url.search)) {
    event.respondWith(staticResponse(url.href));
    return;
  }
  if (request.mode === "navigate") {
    event.respondWith(navigationResponse(request));
  }
});
