/** Registers the offline app-shell service worker (production builds; `force` is for tests). */
export function registerServiceWorker(force = false): void {
  if (!('serviceWorker' in navigator)) return;
  if (!force && !import.meta.env.PROD) return;
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* app still works online */ }); });
  if (document.readyState === 'complete') navigator.serviceWorker.register('/sw.js').catch(() => {});
}
