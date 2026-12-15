/*
 * Service worker of the offline shell (design.md of haccp-wave-2, §5), scope "/". First version by W0: no caching yet,
 * every request goes to the network as before. Lane W2 adds the shell cache (network first, 4 s), the asset cache
 * (cache first, at most 300 entries) and keeps /api/ and /pruefung/ out of every cache.
 */
self.addEventListener('message', (event) => {
  // A new version takes over only when the page says its queue is empty.
  if (event.data === 'ready-to-update') self.skipWaiting();
});
