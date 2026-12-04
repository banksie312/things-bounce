/* Service worker for the Dashboard app: shows reminder pushes and, when one is tapped,
   opens the Dashboard app on this device, which forwards to the dashboard's To-dos. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const open = new URL(d.url || './?open=todos', self.registration.scope).href;
  e.waitUntil(self.registration.showNotification(d.title || 'Work Dashboard', {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    icon: new URL('dashboard/icon-192.png', self.registration.scope).href,
    badge: new URL('dashboard/icon-192.png', self.registration.scope).href,
    data: { url: open, todo: d.todo || '' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || new URL('./?open=todos', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.startsWith(self.registration.scope) && 'focus' in w) {
        try { await w.focus(); if ('navigate' in w) await w.navigate(url); return; } catch (err) {}
      }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('pushsubscriptionchange', e => {
  /* The browser rotated this device's push address: tell the page to re-register next time it opens. */
  e.waitUntil(self.registration.showNotification('Work Dashboard', { body: 'Open the Dashboard app once to keep reminders on.', tag: 'resub', data: { url: self.registration.scope } }));
});
