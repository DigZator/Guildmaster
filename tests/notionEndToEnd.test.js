// The real Notion SDK client in front of a scripted network: what a caller actually sees in each situation.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@notionhq/client');
const { createNotionFetch } = require('../shared/notion/safeFetch');
const { createThrottle } = require('../shared/notion/throttle');
const { isSafeToRetry } = require('../shared/notion/retryPolicy');

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const ok = (extra = {}) => json(200, { object: 'page', id: 'p1', ...extra });
const apiError = (status, code, headers = {}) => json(status, { object: 'error', status, code, message: code }, headers);
const netError = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });

function setup(script) {
    const calls = []; const logs = []; const next = [...script];
    const client = new Client({ auth: 'test-token', fetch: createNotionFetch({
        throttle: createThrottle({ ratePerSec: 1000, burst: 1000 }), sleep: async () => {}, log: { warn: (m) => logs.push(m) },
        fetchImpl: async (url, init) => { calls.push(`${init.method} ${new URL(url).pathname}`); const r = next.shift(); if (r instanceof Error) throw r; return r; },
    }), logLevel: 'error' });
    return { client, calls, logs };
}
const update = (client) => client.pages.update({ page_id: 'p1', properties: {} });
const query = (client) => client.dataSources.query({ data_source_id: 'ds1', page_size: 1 });
const rejection = async (p) => { try { await p; } catch (e) { return e; } assert.fail('expected a rejection'); };

test('end to end: a rate-limited write is retried by the client and the caller just gets the result', async () => {
    const { client, calls, logs } = setup([apiError(429, 'rate_limited', { 'retry-after': '0' }), ok()]);
    assert.equal((await update(client)).id, 'p1');
    assert.equal(calls.length, 2);
    assert.match(logs[0], /rate limited \(429\)/);
});

test('end to end: a write that is still rate limited after the client\'s retries fails with a code that is safe to retry', async () => {
    const limited = () => apiError(429, 'rate_limited', { 'retry-after': '0' });
    const { client, calls } = setup([limited(), limited(), limited(), ok()]);
    const e = await rejection(update(client));
    assert.equal(e.code, 'rate_limited');
    assert.equal(isSafeToRetry(e), true);
    assert.equal(calls.length, 3);
});

test('end to end: a read that gets a server error is retried and the caller never sees the error', async () => {
    const { client, calls } = setup([apiError(503, 'service_unavailable'), ok({ results: [] })]);
    const r = await query(client);
    assert.equal(r.id, 'p1');
    assert.deepEqual(calls, ['POST /v1/data_sources/ds1/query', 'POST /v1/data_sources/ds1/query']);
});

test('end to end: a write that gets a server error is sent ONCE and fails with a code that is not safe to retry', async () => {
    const { client, calls } = setup([apiError(503, 'service_unavailable'), ok()]);
    const e = await rejection(update(client));
    assert.equal(e.code, 'service_unavailable');
    assert.equal(isSafeToRetry(e), false);
    assert.equal(calls.length, 1);
});

test('end to end: a write whose connection was never made is retried and succeeds', async () => {
    const { client, calls } = setup([netError('ENOTFOUND'), ok()]);
    assert.equal((await update(client)).id, 'p1');
    assert.equal(calls.length, 2);
});

test('end to end: a write whose connection dropped mid-request is sent ONCE and the caller sees the error', async () => {
    const { client, calls } = setup([netError('ECONNRESET'), ok()]);
    const e = await rejection(update(client));
    assert.equal(isSafeToRetry(e), false);
    assert.equal(calls.length, 1);
});

test('end to end: a not-found or validation error is passed through untouched, once', async () => {
    for (const [status, code] of [[404, 'object_not_found'], [400, 'validation_error'], [409, 'conflict_error']]) {
        const { client, calls } = setup([apiError(status, code), ok()]);
        const e = await rejection(query(client));
        assert.equal(e.code, code);
        assert.equal(calls.length, 1);
    }
});
