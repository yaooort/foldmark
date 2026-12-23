const cacheName = 'foldmark-shell-v1'
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      const page = await fetch('/', { cache: 'no-store' })
      if (!page.ok) throw Error('Missing app shell')
      const html = await page.clone().text()
      const assets = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+|\/mark.svg)"/g)].map((m) => m[1])
      await cache.addAll(assets)
      await cache.put('/', page)
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('foldmark-shell-') && name !== cacheName) await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (
    event.request.method !== 'GET' ||
    url.origin !== location.origin ||
    url.pathname.startsWith('/api/')
  )
    return
  if (!['/', '/mark.svg'].includes(url.pathname) && !url.pathname.startsWith('/assets/')) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName)
      const hit = await cache.match(url.pathname)
      if (hit) return hit
      const res = await fetch(event.request)
      if (res.ok) await cache.put(url.pathname, res.clone())
      return res
    })(),
  )
})
