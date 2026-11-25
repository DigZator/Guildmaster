const { NotionBusyError } = require('./retryPolicy');

// Creates a rate-limiting throttler using theoretical arrival time
function createThrottle({ ratePerSec = 3, burst = 3, maxWaitMs = 20_000, maxPauseMs = 15_000, now = Date.now } = {}) {
    // Minimum spacing (in ms) between consecutive steady-state requests.
    const interval = 1000 / ratePerSec;
    // Extra headroom (in ms) allowing `burst` reqs to be eligible without waiting
    const tolerance = (burst - 1) * interval;
    let tat = 0;            // theoretical arrival time tracking future request pacing
    let pausedUntil = 0;    // epoch ms until which all acquisitions are held

    return {
        // Reserve a slot and resolve immediately or after `wait` ms - reject with NotionBusyError
        acquire() {
            const t = now();
            const eligible = Math.max(t, tat - tolerance, pausedUntil);
            const wait = eligible - t;
            if (wait > maxWaitMs) return Promise.reject(new NotionBusyError(wait));
            tat = Math.max(tat, t) + interval;
            if (wait <= 0) return Promise.resolve();
            return new Promise(resolve => setTimeout(resolve, wait));
        },
        // Pauses new acquisitions for up to `maxPauseMs` without shortening an already longer pause.
        pauseFor(ms) {
            pausedUntil = Math.max(pausedUntil, now() + Math.min(Math.max(ms, 0), maxPauseMs));
        },
    };
}

module.exports = { createThrottle };
