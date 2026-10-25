// Vaivi College Engine - Web Share Target Service Worker Handler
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
