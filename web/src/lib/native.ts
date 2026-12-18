// Inside the Android app (Capacitor) the web view is drawn under the status and navigation bars.
// Keep a baseline gap there; the real insets, when the system provides them, are larger and win in CSS (see --safe-top / --safe-bottom).
const cap = (globalThis as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
if (typeof document !== 'undefined' && cap?.isNativePlatform?.()) {
  document.documentElement.style.setProperty('--native-top', '30px');
  document.documentElement.style.setProperty('--native-bottom', '16px');
}
export {};
