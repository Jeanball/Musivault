/**
 * Register the minimal PWA service worker so browsers recognize Musivault as
 * an installable Web App (Chromium, Android WebAPK, Edge, Brave, Vivaldi, etc.).
 * Fails silently on insecure origins (plain HTTP on LAN) or private windows
 * where service workers are disallowed.
 */
export function registerServiceWorker(): void {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
        return;
    }

    const register = () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
            // Expected on non-HTTPS LAN origins or browsers blocking service workers.
        });
    };

    if (document.readyState === 'complete') {
        register();
    } else {
        window.addEventListener('load', register, { once: true });
    }
}
