// ─── TTL store ──────────────────────────────────────────────────────────────
// A per-user store whose entries forget themselves after a fixed time.
//   const store = createTtlStore({ ttlMs: 60_000 });
//   store.set(userId, data)   remembers it and (re)starts the clock; the old timer, if any, is cancelled
//   store.get(userId)         the data, or undefined
//   store.has(userId)         true or false
//   store.delete(userId)      forgets it and cancels the pending timer; true if something was there
// The timer is not unref'd: a pending entry keeps the process alive until it expires, as the hand-written stores did.
function createTtlStore({ ttlMs }) {
    const entries = new Map();   // key -> data
    const timers = new Map();    // key -> pending timer

    // Cancels and forgets the expiry timer for `key` so a stale timer cannot delete newer data
    function clearTimer(key) {
        if (timers.has(key)) {
            clearTimeout(timers.get(key));
            timers.delete(key);
        }
    }

    return {
        // Stores `data` under `key` and restarts its expiry countdown
        set(key, data) {
            // Drop any previous timer first so overwriting a key resets its lifetime
            clearTimer(key);
            entries.set(key, data);
            // Remove both the entry and its timer once the TTL elapses
            timers.set(key, setTimeout(() => {
                entries.delete(key);
                timers.delete(key);
            }, ttlMs));
        },
        // Returns the data for `key`, or undefined if it is missing or has expired
        get(key) {
            return entries.get(key);
        },
        // Returns whether `key` currently holds unexpired data
        has(key) {
            return entries.has(key);
        },
        // Removes `key` early and returns true if it existed
        delete(key) {
            // Cancel the timer so it does not fire later for a key that is already gone
            clearTimer(key);
            return entries.delete(key);
        },
    };
}

module.exports = { createTtlStore };