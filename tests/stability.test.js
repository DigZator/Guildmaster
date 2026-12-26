require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { root } = require('./helpers/repo');

const gamesPath = require.resolve('../shared/notion/games');
const cachePath = require.resolve('../shared/data-access/cache');

// Loads a fresh cache 
function freshCache() {
    const calls = [];
    require.cache[gamesPath] = { id: gamesPath, filename: gamesPath, loaded: true, exports: {
        fetchGames: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
    } };
    delete require.cache[cachePath];
    const realSetInterval = global.setInterval;
    global.setInterval = () => 0;
    try { return { cache: require(cachePath), calls }; } finally { global.setInterval = realSetInterval; }
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const game = (uid) => ({ uid, createdTime: '2026-01-01' });

test('callers during the first load wait for that one fetch', async () => {
    const { cache, calls } = freshCache();
    cache.refreshCache();
    const waiting = cache.getCachedGames();
    assert.equal(calls.length, 1);
    calls[0].resolve([game('a')]);
    assert.equal((await waiting).length, 1);
});

test('a failed first load throws instead of returning an empty list', async () => {
    const { cache, calls } = freshCache();
    const waiting = cache.getCachedGames();
    calls[0].reject(new Error('Notion down'));
    await assert.rejects(waiting, /Notion down/);
});

test('a later failure keeps serving the last good list', async () => {
    const { cache, calls } = freshCache();
    const first = cache.getCachedGames();
    calls[0].resolve([game('a')]);
    await first;
    cache.invalidateCache();
    const second = cache.getCachedGames();
    calls[1].reject(new Error('Notion down'));
    assert.equal((await second)[0].uid, 'a');
});

test('a routine refresh in progress does not make callers wait', async (t) => {
    const { cache, calls } = freshCache();
    const first = cache.getCachedGames();
    calls[0].resolve([game('a')]);
    await first;
    const later = Date.now() + 24 * 60 * 60 * 1000;
    t.mock.method(Date, 'now', () => later);
    cache.refreshCache();
    assert.equal((await cache.getCachedGames())[0].uid, 'a');
});

test('a refresh callback can read the cache without deadlocking', async () => {
    const { cache, calls } = freshCache();
    let seen;
    cache.onCacheRefresh(async () => { seen = await cache.getCachedGames(); });
    const done = cache.refreshCache();
    calls[0].resolve([game('a')]);
    await done;
    assert.equal(seen[0].uid, 'a');
});

test('peek never waits, even while Notion is slow', async () => {
    const { cache, calls } = freshCache();
    assert.deepEqual(cache.peekCachedGames(), []);
    calls[0].resolve([game('a')]);
    await tick();
    cache.invalidateCache();
    assert.equal(cache.peekCachedGames()[0].uid, 'a');
    assert.equal(calls.length, 2);
});

test('an invalidation during a fetch causes a second fetch for later callers', async () => {
    const { cache, calls } = freshCache();
    cache.refreshCache();
    cache.invalidateCache();
    const waiting = cache.getCachedGames();
    calls[0].resolve([game('old')]);
    await tick();
    assert.equal(calls.length, 2);
    calls[1].resolve([game('new')]);
    assert.equal((await waiting)[0].uid, 'new');
});

test('a rejected event handler is logged and does not end the process', async (t) => {
    const client = require('../client');
    const logged = t.mock.method(console, 'error', () => {});
    client.on('stabilityProbe', async () => { throw new Error('boom'); });
    client.emit('stabilityProbe');
    await tick();
    await tick();
    assert.equal(logged.mock.callCount(), 1);
});

test('a failed login ends the process with exit code 1', () => {
    // index.js with its client, boot and reporting modules replaced, so nothing reaches Discord
    const script = `
        const stub = (p, exports) => { const id = require.resolve(p); require.cache[id] = { id, filename: id, loaded: true, exports }; };
        stub('dotenv', { config() {} });
        stub('./core/channelMap', { applyToEnv() {} });
        stub('./core/roleVars', { report() {} });
        stub('./core/boot', () => {});
        stub('./features/league', { suggestions: { start() {} } });
        stub('./shared/health/health', { startHealth() {} });
        stub('./shared/data-access/backups', { startBackups() {} });
        stub('./shared/data-access/cache', { refreshCache() {} });
        stub('./client', { once() {}, login: () => Promise.reject(new Error('bad token')) });
        setInterval(() => {}, 1000);
        require('./index');
    `;
    const child = spawnSync(process.execPath, ['-e', script], { cwd: path.resolve(root), encoding: 'utf8', timeout: 20000 });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /bad token/);
});

test('the daily timer starts even when the startup check fails', async (t) => {
    const stub = (p, exports) => { const id = require.resolve(p); require.cache[id] = { id, filename: id, loaded: true, exports }; };
    stub('../features/games/activation/activationQueue', { getQueue: () => { throw new Error('damaged queue'); } });
    stub('../shared/utilities/errorReporter', { reportError: async () => {} });
    stub('../shared/data-access/cache', {});
    stub('../features/games/announcementHelper', {});
    t.mock.method(console, 'error', () => {});
    t.mock.method(console, 'log', () => {});
    const timers = t.mock.method(global, 'setInterval', () => 0);
    let ready;
    require('../features/games/activation/scheduler').init({
        once: (_event, fn) => { ready = fn; },
        channels: { cache: { get: () => ({}) } },
    });
    await ready();
    assert.equal(timers.mock.callCount(), 1);
});
