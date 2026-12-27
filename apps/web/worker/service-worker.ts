/**
 * Keeps a copy of the app in the browser, so that it opens without its server. Mail is not in here. The app stores that
 * itself, and nothing under `/api` ever passes through this file.
 */

/** Every file of this build, and a name for all of them together. The build writes both in front of this code. */
declare const FILES: readonly string[];
declare const VERSION: string;

const CACHE = `relaymail-${VERSION}`;
/** A server that can't be reached doesn't always refuse right away. */
const PATIENCE = 3000;
const LOCKED = '?locked';

const worker = self as unknown as ServiceWorkerGlobalScope;

async function keepCopy(): Promise<void> {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES);
  // An older copy may not be able to read mail that a newer app has stored, so it is never used again.
  await worker.skipWaiting();
}

async function removeOldCopies(): Promise<void> {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith('relaymail-') && name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
}

/** The page comes from the server as long as there is one, so that nobody has to wait for an update. */
async function answer(request: Request, name: string): Promise<Response> {
  const copy = await caches.match(name, { cacheName: CACHE });
  if (!copy) return fetch(request);
  // A newer page asks for files with other names, which never get here.
  if (request.mode !== 'navigate') return copy;
  const late = new Promise<Response>((resolve) => setTimeout(() => resolve(copy), PATIENCE));
  const response = await Promise.race([fetch(request), late]).catch(() => copy);
  // Only the browser can ask for the access password, and it doesn't while a request is in here.
  if (response.status === 401) return Response.redirect(`/${LOCKED}`);
  return response.status < 500 ? response : copy;
}

worker.addEventListener('install', (event) => event.waitUntil(keepCopy()));
worker.addEventListener('activate', (event) => event.waitUntil(removeOldCopies()));
worker.addEventListener('fetch', (event) => {
  const { method, url } = event.request;
  const { origin, pathname, search } = new URL(url);
  const isOurs = method === 'GET' && origin === location.origin && FILES.includes(pathname);
  if (isOurs && search !== LOCKED) event.respondWith(answer(event.request, pathname));
});
