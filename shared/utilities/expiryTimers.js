// Creates a keyed timer registry where each key expires after `ttlMs`, and rescheduling a key restarts its countdown
function createExpiryTimers({ ttlMs }) {
    const timers = new Map();   // key -> pending timer

    return {
        // Starts (or restarts) the countdown for `key` and runs `onExpire` once it elapses
        schedule(key, onExpire) {
            // Cancel any existing timer for this key so only one expirey can ever fire per key
            if (timers.has(key)) clearTimeout(timers.get(key));
            const handle = setTimeout(async () => {
                // Drop the entry first so pending() is accurate while the callback runs
                timers.delete(key);
                await onExpire();
            }, ttlMs);
            // Track the handle so it can be cancelled or counted later
            timers.set(key, handle);
        },
        // Returns how many timeers are still waiting to expire
        pending() {
            return timers.size;
        },
    };
}

module.exports = { createExpiryTimers };
