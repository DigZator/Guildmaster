require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createNotionFetch, isReadOnly } = require('../shared/notion/safeFetch');
const { isSafeToRetry, NotionBusyError } = require('../shared/notion/retryPolicy');

const BASE = 'https://api.notion.com/v1';
const QUERY = `${BASE}/data_sources/abc/query`;
const WRITE = `${BASE}/pages`;
const READ = `${BASE}/pages/abc`;
const res = (status, headers = {}) => { const r = new Response(status === 204 ? null : '{}', { status, headers }); r.drained = false; const real = r.arrayBuffer.bind(r); r.arrayBuffer = () => { r.drained = true; return real(); }; return r; };
const netError = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

// script: a list of results, each a Response or an Error, used one per attempt
function rig(script, extra = {}) {
    const calls = []; const sleeps = []; const logs = []; const acquired = []; const paused = [];
    const throttle = { acquire: async () => { acquired.push(calls.length); }, pauseFor: (ms) => paused.push(ms) };
    const next = [...script];
    const f = createNotionFetch({
        throttle, sleep: async (ms) => { sleeps.push(ms); }, log: { warn: (m) => logs.push(m) },
        fetchImpl: async (url, init) => { calls.push([url, init]); const r = next.shift(); if (r instanceof Error) throw r; return r; },
        ...extra,
    });
    return { f, calls, sleeps, logs, acquired, paused };
}

test('safeFetch: a good answer passes straight through with the request untouched', async () => {
    const r = rig([res(200)]);
    const init = { method: 'POST', headers: { a: 'b' }, body: '{"x":1}', agent: 'AG' };
    const out = await r.f(WRITE, init);
    assert.equal(out.status, 200);
    assert.deepEqual(r.calls, [[WRITE, init]]);
    assert.deepEqual(r.sleeps, []);
    assert.deepEqual(r.logs, []);
});

test('safeFetch: every attempt waits for a throttle slot first', async () => {
    const r = rig([res(503), res(503), res(200)]);
    await r.f(READ, { method: 'GET' });
    assert.equal(r.calls.length, 3);
    assert.deepEqual(r.acquired, [0, 1, 2]);
});

test('safeFetch: a refused slot (queue too long) sends nothing', async () => {
    const calls = [];
    const f = createNotionFetch({ throttle: { acquire: () => Promise.reject(new NotionBusyError(30000)), pauseFor() {} }, fetchImpl: async () => { calls.push(1); return res(200); }, log: { warn() {} } });
    await assert.rejects(() => f(WRITE, { method: 'POST' }), (e) => e.code === 'notion_busy' && isSafeToRetry(e));
    assert.deepEqual(calls, []);
});

test('safeFetch: a 429 is handed back for the client to retry, and the throttle is paused for Retry-After', async () => {
    const r = rig([res(429, { 'retry-after': '3' })]);
    const out = await r.f(WRITE, { method: 'POST' });
    assert.equal(out.status, 429);
    assert.deepEqual(r.paused, [3000]);
    assert.equal(r.calls.length, 1);
    assert.match(r.logs[0], /rate limited \(429\).*3000 ms/);
});

test('safeFetch: a 429 with no Retry-After pauses for nothing and is still handed back', async () => {
    const r = rig([res(429)]);
    assert.equal((await r.f(READ, { method: 'GET' })).status, 429);
    assert.deepEqual(r.paused, [0]);
});

test('safeFetch: a connection that was never made is retried for a WRITE too, twice, with growing delays', async () => {
    for (const code of ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']) {
        const r = rig([netError(code), netError(code), res(200)]);
        const out = await r.f(WRITE, { method: 'POST', body: '{}' });
        assert.equal(out.status, 200, code);
        assert.deepEqual(r.sleeps, [1000, 2000], code);
        assert.equal(r.calls.length, 3);
    }
});

test('safeFetch: after the last retry the original error is thrown', async () => {
    const e = netError('ENOTFOUND');
    const r = rig([netError('ENOTFOUND'), netError('ENOTFOUND'), e]);
    await assert.rejects(() => r.f(WRITE, { method: 'POST' }), (err) => err === e);
    assert.equal(r.calls.length, 3);
});

test('safeFetch: a dropped connection on a WRITE is not retried (it may have been applied)', async () => {
    for (const code of ['ECONNRESET', 'ETIMEDOUT', 'UND_ERR_SOCKET']) {
        const e = netError(code);
        const r = rig([e, res(200)]);
        await assert.rejects(() => r.f(WRITE, { method: 'POST' }), (err) => err === e);
        assert.equal(r.calls.length, 1, code);
        assert.deepEqual(r.sleeps, []);
        assert.equal(isSafeToRetry(e), false);
    }
    const patch = rig([netError('ECONNRESET'), res(200)]);
    await assert.rejects(() => patch.f(`${BASE}/pages/abc`, { method: 'PATCH' }));
    assert.equal(patch.calls.length, 1);
});

test('safeFetch: reads (GET, POST query, POST search) are retried on a dropped connection', async () => {
    for (const [url, method] of [[READ, 'GET'], [QUERY, 'POST'], [`${BASE}/search`, 'POST']]) {
        const r = rig([netError('ECONNRESET'), res(200)]);
        assert.equal((await r.f(url, { method })).status, 200, `${method} ${url}`);
        assert.equal(r.calls.length, 2);
    }
});

test('safeFetch: a server error on a read is retried, the failed body is drained, and the delays are 1 s then 2 s', async () => {
    const first = res(503), second = res(500);
    const r = rig([first, second, res(200)]);
    assert.equal((await r.f(QUERY, { method: 'POST' })).status, 200);
    assert.deepEqual(r.sleeps, [1000, 2000]);
    assert.equal(first.drained, true);
    assert.equal(second.drained, true);
    for (const status of [500, 502, 503, 504]) {
        const q = rig([res(status), res(200)]);
        assert.equal((await q.f(READ, { method: 'GET' })).status, 200, String(status));
    }
});

test('safeFetch: when a read keeps failing the last response is handed back for the client to turn into an error', async () => {
    const r = rig([res(503), res(503), res(502)]);
    assert.equal((await r.f(QUERY, { method: 'POST' })).status, 502);
    assert.equal(r.calls.length, 3);
});

test('safeFetch: a server error on a WRITE is handed back at once, with no retry', async () => {
    for (const [url, method] of [[WRITE, 'POST'], [READ, 'PATCH'], [READ, 'DELETE']]) {
        const r = rig([res(503), res(200)]);
        assert.equal((await r.f(url, { method })).status, 503, `${method} ${url}`);
        assert.equal(r.calls.length, 1);
    }
});

test('safeFetch: client errors (400, 401, 404, 409) are never retried, reads or writes', async () => {
    for (const status of [400, 401, 403, 404, 409]) {
        const r = rig([res(status), res(200)]);
        assert.equal((await r.f(QUERY, { method: 'POST' })).status, status);
        assert.equal(r.calls.length, 1);
    }
});

test('safeFetch: unknown errors on a write are thrown at once', async () => {
    const e = new Error('something else');
    const r = rig([e, res(200)]);
    await assert.rejects(() => r.f(WRITE, { method: 'POST' }), (err) => err === e);
    assert.equal(r.calls.length, 1);
});

test('safeFetch: what counts as a read', () => {
    assert.equal(isReadOnly('GET', READ), true);
    assert.equal(isReadOnly(undefined, READ), true);
    assert.equal(isReadOnly('POST', QUERY), true);
    assert.equal(isReadOnly('post', `${BASE}/search`), true);
    assert.equal(isReadOnly('POST', WRITE), false);
    assert.equal(isReadOnly('POST', `${BASE}/pages/abc/query-something`), false);
    assert.equal(isReadOnly('PATCH', QUERY), false);
    assert.equal(isReadOnly('DELETE', READ), false);
});

test('retry policy: only a request that cannot have been applied is safe to send again', () => {
    assert.equal(isSafeToRetry(Object.assign(new Error('x'), { code: 'rate_limited' })), true);
    assert.equal(isSafeToRetry(new NotionBusyError(5000)), true);
    assert.equal(isSafeToRetry(netError('ENOTFOUND')), true);
    for (const code of ['request_timeout', 'internal_server_error', 'service_unavailable', 'validation_error', 'object_not_found', 'conflict_error', 'unauthorized', 'restricted_resource']) {
        assert.equal(isSafeToRetry(Object.assign(new Error('x'), { code })), false, code);
    }
    assert.equal(isSafeToRetry(netError('ECONNRESET')), false);
    assert.equal(isSafeToRetry(new Error('plain')), false);
    assert.equal(isSafeToRetry(null), false);
    assert.equal(isSafeToRetry(undefined), false);
});
