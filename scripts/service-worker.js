const scope = self.registration.scope
const prefix = 'zhiyu:' + scope + ':'
const cacheName = prefix + 'VERSION'
const files = /*FILES*/ []
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(cacheName)
      for (let i = 0; i < files.length; i += 12)
        await c.addAll(files.slice(i, i + 12).map((f) => new Request(new URL(f, scope), { cache: 'reload' })))
    })(),
  ),
)
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting()
})
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith(prefix) && k !== cacheName) await caches.delete(k)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const r = e.request
  if (r.method !== 'GET' || !r.url.startsWith(scope) || r.headers.has('Authorization')) return
  const path = r.url.slice(scope.length).split('?')[0]
  if (r.mode !== 'navigate' && !files.includes(path) && !path.startsWith('pdf/') && !path.startsWith('ocr/'))
    return
  e.respondWith(
    (async () => {
      const c = await caches.open(cacheName)
      const key = r.mode === 'navigate' ? new URL('index.html', scope).href : r.url
      const hit = await c.match(key)
      if (hit) return hit
      const res = await fetch(r)
      if (res.ok && !res.redirected) await c.put(key, res.clone())
      return res
    })(),
  )
})
