const registry = new Set();

function createCache(load, { ttlMs = 2 * 60 * 1000, waitMs = 2000 } = {}) {
    let value;
    let loadedAt = 0;        // 0 = never loaded, or marked stale by a write
    let has = false;
    let generation = 0;
    let inFlight = null;

    function refresh() {
        if (inFlight) return inFlight;
        const startedAt = generation;
        inFlight = Promise.resolve().then(load)
            .then((result) => {
                value = result;
                has = true;
                if (startedAt === generation) loadedAt = Date.now();
            })
            .catch(err => console.error('[swrCache] Load failed:', err.message))
            .finally(() => { inFlight = null; });
        return inFlight;
    }

    // Returns the value, or undefined if nothing could be loaded in time
    async function get() {
        if (loadedAt) {
            if (Date.now() - loadedAt > ttlMs) refresh();
            return value;
        }
        let timer;
        const limit = has ? Math.min(waitMs, 700) : waitMs;
        await Promise.race([refresh(), new Promise(resolve => { timer = setTimeout(resolve, limit); })]);
        clearTimeout(timer);
        return has ? value : undefined;
    }

    const markStale = () => { generation++; loadedAt = 0; };
    const cache = { get, refresh, markStale, reset: () => { markStale(); has = false; value = undefined; } };
    registry.add(cache);
    return cache;
}

function markAllStale() {
    for (const cache of registry) cache.markStale();
}

// Forgets everything (tests)
function resetAll() {
    for (const cache of registry) cache.reset();
}

// Wraps a write, so that the next suggestions are loaded again whether or not the write succeeded
const afterWrite = (write) => Promise.resolve(write).finally(markAllStale);

module.exports = { createCache, markAllStale, resetAll, afterWrite };
