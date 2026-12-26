const running = new Set();
let stopping = false;

function track(fn) {
    return async (...args) => {
        const work = fn(...args);
        running.add(work);
        try { return await work; } finally { running.delete(work); }
    };
}

async function shutdown(code, client, { exit = (c) => process.exit(c), waitMs = 10000 } = {}) {
    if (stopping) return;
    stopping = true;
    let timer;
    const limit = new Promise(resolve => { timer = setTimeout(resolve, waitMs); });
    await Promise.race([Promise.allSettled([...running]).then(() => client.destroy?.()), limit]).catch(e => console.error('[Shutdown]', e));
    clearTimeout(timer);
    exit(code);
}

module.exports = { track, shutdown };
