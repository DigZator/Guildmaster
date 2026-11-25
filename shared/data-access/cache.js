const { fetchGames } = require('../notion/games');

const CACHE_TTL = 2 * 60 * 1000; // 2 minutes

let cache = [];
let lastFetched = 0;
let isFetching = false;

// Callbacks - notifying other parts - cache refreshed or fails to refresh
// This allows for decoupled handling of cache updates and errors.
const postRefreshCallbacks = [];
const refreshFailureCallbacks = [];

// Callbacks - cache is refreshed
function onCacheRefresh(fn) {
	postRefreshCallbacks.push(fn);
}

// Callbacks - cache fails to refresh
function onCacheRefreshFailure(fn) {
	refreshFailureCallbacks.push(fn);
}

// Refresh the cache by fetching new data
async function refreshCache() {
    // Prevent multiple simultaneous fetches
    if (isFetching) return;
    isFetching = true;

    // Store the previous cache for callbacks
    const previous = [...cache];
    // Fetch new data and update the cache
    try {
        cache = await fetchGames();
        cache.sort((a, b) => new Date(b.createdTime) - new Date(a.createdTime));
        lastFetched = Date.now();
        // Call post-refresh callbacks with the previous and new cache
        console.log(`[Cache] Refreshed at ${new Date().toLocaleTimeString()}`);
        for (const fn of postRefreshCallbacks) {
        	try { await fn(previous, cache); } catch (e) { console.error('[Cache] Callback error:', e); }
        }
    } catch (err) {
        console.error('[Cache] Failed to refresh:', err);
        for (const fn of refreshFailureCallbacks) {
            try { await fn(err); } catch (e) { console.error('[Cache] Failure-callback error:', e); }
        }
    } finally {
        isFetching = false;
    }
}

// Get the cached games, refreshing if necessary
async function getCachedGames() {
    if (cache.length === 0 || Date.now() - lastFetched > CACHE_TTL) {
        await refreshCache();
    }
    return cache;
}

// Invalidate the cache, forcing a refresh on the next access
function invalidateCache() {
    lastFetched = 0;
    console.log('[Cache] Invalidated');
}

// Set up a periodic refresh of the cache
setInterval(refreshCache, CACHE_TTL);

module.exports = { getCachedGames, invalidateCache, refreshCache, onCacheRefresh, onCacheRefreshFailure };
