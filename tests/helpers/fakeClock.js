// A 20-line fake scheduler: replaces the global setTimeout and clearTimeout, so a test can move time by hand.
// Works on any Node version (no mock.timers). Always call restore() in a finally block.
function installFakeClock() {
    const real = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout };
    let now = 0;
    let nextId = 1;
    const timers = new Map();   // id -> { at, fn }
    global.setTimeout = (fn, ms) => { const id = nextId++; timers.set(id, { at: now + (ms || 0), fn }); return id; };
    global.clearTimeout = (id) => { timers.delete(id); };
    return {
        advance(ms) {
            const target = now + ms;
            for (;;) {
                let due = null;
                for (const [id, t] of timers) if (t.at <= target && (!due || t.at < due.t.at)) due = { id, t };
                if (!due) break;
                timers.delete(due.id);
                now = due.t.at;
                due.t.fn();
            }
            now = target;
        },
        pending: () => timers.size,
        now: () => now,
        restore() { global.setTimeout = real.setTimeout; global.clearTimeout = real.clearTimeout; },
    };
}
module.exports = { installFakeClock };
