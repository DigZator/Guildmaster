// Phase 4: suggestion caches, ordering, deadlines, price overrides, undated feed items.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { createCache, markAllStale, afterWrite } = require('../shared/data-access/swrCache');
const { prefixFirst } = require('../shared/utilities/rank');
const { withinTime } = require('../shared/utilities/withinTime');

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

test('cache: answers from memory, and after a write loads again', async () => {
    let loads = 0;
    const cache = createCache(async () => ++loads);
    assert.equal(await cache.get(), 1);
    assert.equal(await cache.get(), 1);
    await afterWrite(Promise.resolve());
    assert.equal(await cache.get(), 2);
});

test('cache: a slow or failing load never holds the caller past the limit', async (t) => {
    t.mock.method(console, 'error', () => {});
    let mode = 'ok';
    const cache = createCache(() => (mode === 'ok' ? Promise.resolve('old') : wait(300).then(() => 'new')), { waitMs: 20 });
    await cache.get();
    mode = 'slow';
    markAllStale();
    const started = Date.now();
    assert.equal(await cache.get(), 'old');
    assert.ok(Date.now() - started < 200);
    assert.equal(await createCache(() => Promise.reject(new Error('down'))).get(), undefined);
});

test('suggestions that start with the typed text come first', () => {
    assert.deepEqual(prefixFirst(['Old Orc', 'Orc Camp', 'Sorcery'], 'orc', s => s), ['Orc Camp', 'Old Orc', 'Sorcery']);
});

test('withinTime uses the fallback only when the live result is late', async () => {
    assert.equal(await withinTime(Promise.resolve('live'), 50, () => 'cached'), 'live');
    assert.equal(await withinTime(wait(100).then(() => 'live'), 10, () => 'cached'), 'cached');
});

test('price overrides are read once until the file changes', (t) => {
    const { getPriceOverride } = require('../features/league/shop/floor');
    let mtime = 1;
    const file = require('../shared/data-access/paths').statePath('priceOverrides.json');
    const { statSync, existsSync, readFileSync } = fs;
    let reads = 0;
    t.mock.method(fs, 'statSync', (p, ...a) => (p === file ? { mtimeMs: mtime, size: 1 } : statSync(p, ...a)));
    t.mock.method(fs, 'existsSync', (p) => p === file || existsSync(p));
    t.mock.method(fs, 'readFileSync', (p, ...a) => (p === file ? (reads++, '{"X":5}') : readFileSync(p, ...a)));
    assert.equal(getPriceOverride('X'), 5);
    getPriceOverride('X');
    assert.equal(reads, 1);
    mtime = 2;
    getPriceOverride('X');
    assert.equal(reads, 2);
});

test('RSS: an item without a date is posted once', async (t) => {
    const Parser = require('rss-parser');
    t.mock.method(Parser.prototype, 'parseURL', async () => ({ items: [{ title: 'undated', link: 'https://e.invalid/u' }] }));
    let feed = { url: 'u', name: 'n', channelId: 'c', lastPostUnix: 100 };
    const id = require.resolve('../features/messaging/rss/store');
    require.cache[id] = { id, filename: id, loaded: true, exports: { getFeeds: () => [feed], updateFeed: (_u, change) => { feed = { ...feed, ...change }; } } };
    const { pollAllFeeds } = require('../features/messaging/rss/fetcher');
    let sent = 0;
    const client = { channels: { fetch: async () => ({ send: async () => { sent++; } }) } };
    await pollAllFeeds(client);
    await pollAllFeeds(client);
    assert.equal(sent, 1);
    assert.equal(feed.lastPostUnix, 100);
});
