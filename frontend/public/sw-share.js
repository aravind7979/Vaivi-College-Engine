// Vaivi College Engine - Web Share Target & Push Notification Service Worker Handler

// 1. Share Target Handler (Receives shared documents directly from WhatsApp / Android)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith((async () => {
      try {
        const formData = await event.request.formData();
        const file = formData.get('file');
        const title = formData.get('title') || '';
        const text = formData.get('text') || '';

        if (file) {
          const cache = await caches.open('vaivi-share-target');
          const headers = new Headers();
          headers.set('x-file-name', encodeURIComponent(file.name || 'circular.pdf'));
          headers.set('x-file-type', file.type || 'application/pdf');
          if (title) headers.set('x-share-title', encodeURIComponent(title));
          if (text) headers.set('x-share-text', encodeURIComponent(text));

          await cache.put('/shared-file-data', new Response(file, { headers }));
        }
      } catch (err) {
        console.error('[SW Share Target Error]:', err);
      }
      return Response.redirect('/?shared=1', 303);
    })());
  }
});

// 2. Web Push Notification Event Listener (Receives push from Google FCM / Apple APNs)
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: '🔔 New Circular', body: event.data.text() };
    }
  }

  const title = data.title || '🔔 New Circular: Vaivi College Engine';
  const options = {
    body: data.body || 'New circular published. Tap to view details.',
    icon: data.icon || '/pwa-192x192.png',
    badge: data.badge || '/pwa-192x192.png',
    tag: data.tag || 'circular-alert',
    renotify: true,
    vibrate: [200, 100, 200],
    data: data.data || { url: data.url || '/' },
    actions: [
      { action: 'view', title: '📄 View Circular' },
      { action: 'close', title: 'Dismiss' }
    ]
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

// 3. Notification Click Handler (Brings PWA to front and opens the specific circular)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  if (event.action === 'close') {
    return;
  }

  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // If a window is already open, focus it and navigate
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client) {
            client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      // Otherwise open a new window
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
