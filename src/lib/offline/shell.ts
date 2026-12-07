export const OFFLINE_CACHE_VERSION = "hfh-offline-v1";
export const OFFLINE_CACHE_PREFIX = "hfh-offline-";
export const OFFLINE_SHELL_PATH = "/offline";

export async function isOfflineShellReady(): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("caches" in window)) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    if (registration?.active?.state !== "activated" ||
        registration.active.scriptURL !== new URL("/sw.js", window.location.origin).href) return false;
    return Boolean(await caches.match(OFFLINE_SHELL_PATH, { cacheName: OFFLINE_CACHE_VERSION }));
  } catch {
    return false;
  }
}

export async function disableOfflineShell(): Promise<void> {
  if ("serviceWorker" in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.unregister()));
  }
  if ("caches" in window) {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(OFFLINE_CACHE_PREFIX)).map((name) => caches.delete(name)));
  }
}
