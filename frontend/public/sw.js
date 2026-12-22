// Minimal network-first service worker for Musivault PWA installability.
// Keeps the HTML shell live (never serves stale hashed bundles) while
// providing a clean offline fallback for page navigations.

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="theme-color" content="#1a1b26" />
  <title>Musivault - Offline</title>
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #1a1b26;
      color: #c0caf5;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 1.5rem;
      box-sizing: border-box;
    }
    .card {
      max-width: 24rem;
      width: 100%;
      background: #24283b;
      border: 1px solid #414868;
      padding: 1.75rem;
      text-align: center;
    }
    .icon {
      width: 2.5rem;
      height: 2.5rem;
      margin: 0 auto 1rem;
      color: #7aa2f7;
    }
    h1 {
      margin: 0 0 0.5rem;
      font-size: 1.25rem;
      font-weight: 600;
    }
    p {
      margin: 0 0 1.25rem;
      font-size: 0.9rem;
      line-height: 1.5;
      opacity: 0.8;
    }
    button {
      background: #7aa2f7;
      color: #1a1b26;
      border: 0;
      padding: 0.6rem 1.25rem;
      font-size: 0.9rem;
      font-weight: 600;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="card">
    <svg class="icon" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
      <path stroke-linecap="round" stroke-linejoin="round" d="M12 20h.01M8.5 16.429a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.177-2.643M10.66 5c4.015-.387 8.087.635 11.34 2.82M2 2l20 20M5 12.859a10 10 0 0 1 5.17-2.69" />
    </svg>
    <h1>Musivault</h1>
    <p>You appear to be offline. Reconnect to reach your Musivault server.</p>
    <button type="button" onclick="window.location.reload()">Retry</button>
  </main>
</body>
</html>`;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') {
    return;
  }

  const url = new URL(event.request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/')
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(OFFLINE_HTML, {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
    )
  );
});
