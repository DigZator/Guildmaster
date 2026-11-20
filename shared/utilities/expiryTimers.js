// One pending "run this when time is up" per key, for paged messages that take their buttons off after a while.
//   const timers = createExpiryTimers({ ttlMs: 10 * 60 * 1000 });
//   timers.schedule(message.id, async () => { ... });   restarts the clock: the previous timer for that key is cancelled
//   timers.pending()                                    how many keys are waiting
// When time is up the timer forgets itself first, then runs the callback. The timer is not unref'd, as before.
function createExpiryTimers({ ttlMs }) {
    const timers = new Map();   // key -> pending timer

    return {
        schedule(key, onExpire) {
            if (timers.has(key)) clearTimeout(timers.get(key));
            const handle = setTimeout(async () => {
                timers.delete(key);
                await onExpire();
            }, ttlMs);
            timers.set(key, handle);
        },
        pending() {
            return timers.size;
        },
    };
}

module.exports = { createExpiryTimers };
