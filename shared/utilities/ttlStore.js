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

    function clearTimer(key) {
        if (timers.has(key)) {
            clearTimeout(timers.get(key));
            timers.delete(key);
        }
    }

    return {
        set(key, data) {
            clearTimer(key);
            entries.set(key, data);
            timers.set(key, setTimeout(() => {
                entries.delete(key);
                timers.delete(key);
            }, ttlMs));
        },
        get(key) {
            return entries.get(key);
        },
        has(key) {
            return entries.has(key);
        },
        delete(key) {
            clearTimer(key);
            return entries.delete(key);
        },
    };
}

module.exports = { createTtlStore };
