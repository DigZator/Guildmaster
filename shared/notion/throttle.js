// Keeps requests under Notion's average rate limit (about 3 per second per integration).
// A request asks for a slot with acquire(); it resolves when the slot comes, in the order requests arrived.
// ratePerSec is the average; burst is how many may go at once after a quiet spell.
// If the next free slot is more than maxWaitMs away the request is refused (NotionBusyError) instead of waiting,
// because the Notion client's own timeout does not cancel a request that is still waiting here.
// pauseFor(ms) holds every later request back (used when Notion says "rate limited, retry after ..."). A pause is capped
// below maxWaitMs, so a pause on its own never makes the queue refuse requests.
const { NotionBusyError } = require('./retryPolicy');

function createThrottle({ ratePerSec = 3, burst = 3, maxWaitMs = 20_000, maxPauseMs = 15_000, now = Date.now } = {}) {
    const interval = 1000 / ratePerSec;
    const tolerance = (burst - 1) * interval;
    let tat = 0;            // the time at which the "bucket" is empty again
    let pausedUntil = 0;

    return {
        acquire() {
            const t = now();
            const eligible = Math.max(t, tat - tolerance, pausedUntil);
            const wait = eligible - t;
            if (wait > maxWaitMs) return Promise.reject(new NotionBusyError(wait));
            tat = Math.max(tat, t) + interval;
            if (wait <= 0) return Promise.resolve();
            return new Promise(resolve => setTimeout(resolve, wait));
        },
        pauseFor(ms) {
            pausedUntil = Math.max(pausedUntil, now() + Math.min(Math.max(ms, 0), maxPauseMs));
        },
    };
}

module.exports = { createThrottle };
