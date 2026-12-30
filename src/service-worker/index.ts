import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `japa-${version}`;
/** the real-world map data, cached as it is used; kept across deploys (the file names carry a hash) */
const GEO_CACHE = 'japa-geo';
// the manifest's paths are relative to the base path; requests are compared by absolute pathname
const abs = (p: string) => new URL(p, self.location.href).pathname;
const ALL = [...immutable.map((f) => abs(f.path)), ...assets.map((f) => abs(f.path))];
/**
 * The six city maps and the detailed world map (src/lib/game/geo, emitted as <name>.<hash>.json assets):
 * 25–240 KB each, and a player opens one or two of them, so they are not downloaded at install. They load on
 * demand and are cached here the first time (GEO_CACHE). The light world map (world-light, 65 KB, the globe
 * on the Japa desk and /play/world) is small and stays in the precache.
 */
const GEO = /\/_app\/immutable\/assets\/(lagos|abuja|ph|london|toronto|houston|world)\.[\w-]+\.json$/;
/**
 * SOUND (owner, 15 Oct): static/audio (about 6 MB of sounds and music) is never precached: a phone downloads a sound the
 * first time the game plays it, and the browser's own cache keeps it. Its requests pass this worker untouched, so the
 * radio's range requests stream as usual.
 */
const AUDIO = /^\/audio\//;
const PRECACHE = ALL.filter((p) => !GEO.test(p) && !AUDIO.test(p));
const KNOWN = new Set(ALL.filter((p) => !AUDIO.test(p)));

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(keys.filter((k) => k !== CACHE && k !== GEO_CACHE).map((k) => caches.delete(k)));
			// map files from older builds (another hash) are no use any more
			const geo = await caches.open(GEO_CACHE);
			for (const req of await geo.keys()) if (!KNOWN.has(new URL(req.url).pathname)) await geo.delete(req);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	// a page load with no network gets the cached offline card instead of the browser's dino
	if (request.mode === 'navigate') {
		event.respondWith(fetch(new Request(request, { cache: 'no-store' })).catch(() => caches.match('/offline.html').then((r) => r ?? Response.error())));
		return;
	}
	if (GEO.test(url.pathname)) {
		// immutable (hashed) map data: from the cache when we have it, else the network, kept for next time
		event.respondWith(
			caches.open(GEO_CACHE).then(async (c) => {
				const hit = await c.match(request);
				if (hit) return hit;
				const res = await fetch(request);
				if (res.ok) await c.put(request, res.clone()).catch(() => {});
				return res;
			})
		);
		return;
	}
	if (KNOWN.has(url.pathname)) {
		event.respondWith(caches.open(CACHE).then((c) => c.match(request).then((r) => r ?? fetch(request))));
	}
});

self.addEventListener('push', (event) => {
	let data: { title?: string; body?: string; url?: string } = {};
	try {
		data = event.data?.json() ?? {};
	} catch {
		data = {};
	}
	event.waitUntil(
		self.registration.showNotification(data.title ?? 'Japa', {
			body: data.body ?? '',
			icon: '/icon-192.png',
			badge: '/icon-192.png',
			data: { url: data.url ?? '/play' }
		})
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = (event.notification.data?.url as string) ?? '/play';
	event.waitUntil(
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
			for (const c of list) {
				if ('focus' in c) {
					void c.navigate(url);
					return c.focus();
				}
			}
			return self.clients.openWindow(url);
		})
	);
});
