self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><title>Alpha Nexus AI</title><meta name="viewport" content="width=device-width"><body style="background:#0b111b;color:#edf4fb;font:16px system-ui;padding:36px"><h1>Alpha Nexus AI</h1><p>Reconnect to access verified research data.</p></body>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}}
  )))
})
