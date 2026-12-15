// CatalogTalk offline support for the viewer, and chat push notifications.
// - Viewer pages (/b/<slug>): network first, last copy kept for offline.
// - Built JS/CSS (/_next/static): cache first (file names are content hashes).
// - Page images from storage: cache first.
// Dashboard and login pages are never cached.
const VERSION = 'ct-offline-v1'
const SHELL = VERSION + '-shell'
const IMAGES = VERSION + '-images'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ct-offline-') && !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  const sameOrigin = url.origin === self.location.origin

  if (sameOrigin && req.mode === 'navigate' && /^\/b\/[^/]+$/.test(url.pathname)) {
    event.respondWith(networkFirst(req, SHELL))
    return
  }
  if (sameOrigin && url.pathname.startsWith('/_next/static/')) {
    event.respondWith(cacheFirst(req, SHELL))
    return
  }
  if (req.destination === 'image' && url.pathname.includes('/storage/v1/object/')) {
    // Signed URLs change on every page load, so the cache key is the object path without the token.
    const key = url.pathname.includes('/object/sign/') ? new Request(url.origin + url.pathname) : req
    event.respondWith(cacheFirst(req, IMAGES, key))
  }
})

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName)
  try {
    const res = await fetch(req)
    if (res.ok) cache.put(req, res.clone())
    return res
  } catch {
    const hit = await cache.match(req)
    if (hit) return hit
    return new Response('이 플립북은 오프라인 상태에서 열 수 없어요. 인터넷에 연결한 뒤 한 번 열어 주세요.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
}

async function cacheFirst(req, cacheName, keyReq = req) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(keyReq)
  if (hit) return hit
  const res = await fetch(req)
  if (res.ok || res.type === 'opaque') cache.put(keyReq, res.clone())
  return res
}

// Chat push: show a notification unless the user is already looking at that chat.
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const looking = wins.some((w) => {
        try {
          return w.focused && data.url && new URL(w.url).pathname === data.url
        } catch {
          return false
        }
      })
      if (looking) return
      await self.registration.showNotification(data.title || '카탈로그톡', {
        body: data.body || '',
        tag: data.tag,
        renotify: true,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        vibrate: [200, 100, 200],
        data: { url: data.url || '/dashboard/chat' },
      })
    })()
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/dashboard/chat'
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus()
          if ('navigate' in w) await w.navigate(url)
          return
        }
      }
      await self.clients.openWindow(url)
    })()
  )
})
