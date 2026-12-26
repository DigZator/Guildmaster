const { fetchGames } = require('../notion/games');

const CACHE_TTL = 2 * 60 * 1000; // 2 minutes

let cache = [];
let lastFetched = 0;
let loaded = false;      // true once any fetch has succeeded
let lastError = null;    // why the last fetch failed
let generation = 0;      // bumped by invalidateCache, so an older fetch is not treated as fresh
let inFlight = null;     // { promise, generation } of the running fetch
let queued = null;       // follow-up fetch waiting for an outdated one to finish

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

// Fetches once and stores the result. Never rejects: a failure is logged and remembered in lastError.
async function fetchAndStore(startedAt) {
    // Store the previous cache for callbacks
    const previous = [...cache];
    try {
        const games = await fetchGames();
        games.sort((a, b) => new Date(b.createdTime) - new Date(a.createdTime));
        cache = games;
        loaded = true;
        lastError = null;
        if (startedAt === generation) lastFetched = Date.now();
        inFlight = null;     // the data is in: nobody needs to wait for the callbacks
        console.log(`[Cache] Refreshed at ${new Date().toLocaleTimeString()}`);
        for (const fn of postRefreshCallbacks) {
            try { await fn(previous, cache); } catch (e) { console.error('[Cache] Callback error:', e); }
        }
    } catch (err) {
        lastError = err;
        inFlight = null;
        console.error('[Cache] Failed to refresh:', err);
        for (const fn of refreshFailureCallbacks) {
            try { await fn(err); } catch (e) { console.error('[Cache] Failure-callback error:', e); }
        }
    }
}

// Refresh the cache. Callers that arrive during a fetch wait for that same fetch.
function refreshCache() {
    if (queued) return queued;
    if (inFlight) {
        if (inFlight.generation === generation) return inFlight.promise;
        // The running fetch started before an invalidation, so fetch again after it
        queued = inFlight.promise.then(() => { queued = null; return refreshCache(); });
        return queued;
    }
    const startedAt = generation;
    const promise = fetchAndStore(startedAt);
    inFlight = { promise, generation: startedAt };
    return promise;
}

function isStale() {
    return !loaded || Date.now() - lastFetched > CACHE_TTL;
}

// Get the cached games, refreshing if necessary. Throws if the games have never been loaded.
async function getCachedGames() {
    // While a routine refresh is running, answer with the current list. After an invalidation, wait for new data.
    const routineRefreshRunning = inFlight && loaded && lastFetched !== 0;
    if (isStale() && !routineRefreshRunning) await refreshCache();
    if (!loaded) throw lastError ?? new Error('Games have not been loaded yet');
    return cache;
}

// For autocomplete: returns what is cached without waiting, and refreshes in the background when stale.
function peekCachedGames() {
    if (isStale()) refreshCache();
    return cache;
}

// Invalidate the cache, forcing a refresh on the next access
function invalidateCache() {
    generation++;
    lastFetched = 0;
    console.log('[Cache] Invalidated');
}

// Set up a periodic refresh of the cache
setInterval(refreshCache, CACHE_TTL);

module.exports = { getCachedGames, peekCachedGames, invalidateCache, refreshCache, onCacheRefresh, onCacheRefreshFailure };
