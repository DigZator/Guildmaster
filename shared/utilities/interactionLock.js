// Tracks held keys
const held = new Map();

// Claims `key` if nobody holds it, returning true on success and false if it is already held or colling down
function tryAcquire(key) {
    // Refuse if the key is locked or still inside its post-release cooldown
    if (held.has(key)) return false;
    // Store null as a placeholder since an active lock has no timer yet
    held.set(key, null);
    return true;
}

// Releases `key`, optionally keeping it blocked for `holdMs` as a cooldown before it can be acquired again
function release(key, { holdMs = 0 } = {}) {
    // Cancle any cooldown timer already running so it cannot delete the key early
    const existing = held.get(key);
    if (existing) clearTimeout(existing);

    // Keep the key held until the cooldown ends, then free it
    if (holdMs > 0) {
        const timer = setTimeout(() => held.delete(key), holdMs);
        // Let the process exit wihtout waiting on this timer
        if (timer.unref) timer.unref();
        // Replace the placeholder with the timer so the key stays blocked
        held.set(key, timer);
        return;
    }
    // No cooldown requested, so free the key imediately
    held.delete(key);
}

module.exports = { tryAcquire, release };