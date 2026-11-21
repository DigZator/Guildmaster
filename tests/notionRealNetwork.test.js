// The Notion client and the queueing fetch against REAL local sockets (no Notion): proves the error shapes the retry rules
// rely on are what Node's own fetch really produces.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { Client } = require('@notionhq/client');
const { createNotionFetch } = require('../shared/notion/safeFetch');
const { createThrottle } = require('../shared/notion/throttle');
const { isSafeToRetry } = require('../shared/notion/retryPolicy');

function listen(handler) {
    return new Promise(resolve => { const server = http.createServer(handler); server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })); });
}
function makeClient(port, { logs = [] } = {}) {
    return new Client({ auth: 't', baseUrl: `http://127.0.0.1:${port}`, logLevel: 'error', fetch: createNotionFetch({
        throttle: createThrottle({ ratePerSec: 1000, burst: 1000 }), sleep: async () => {}, log: { warn: (m) => logs.push(m) } }) });
}
const send = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
async function closedPort() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }
const rejection = async (p) => { try { await p; } catch (e) { return e; } assert.fail('expected a rejection'); };

test('real network: a closed port is a connection that was never made, so it is retried and then reported as safe to retry', async () => {
    const port = await closedPort(); const logs = [];
    const client = makeClient(port, { logs });
    const e = await rejection(client.pages.update({ page_id: 'p1', properties: {} }));
    assert.equal(e.cause?.code, 'ECONNREFUSED');
    assert.equal(isSafeToRetry(e), true);
    assert.equal(logs.filter(l => /trying again/.test(l)).length, 2);       // the write was tried 3 times in all
});

test('real network: a real 429 with Retry-After is retried by the client and then succeeds', async () => {
    let hits = 0; const logs = [];
    const { server, port } = await listen((req, res) => { hits++; req.resume(); if (hits === 1) send(res, 429, { object: 'error', status: 429, code: 'rate_limited', message: 'slow down' }, { 'retry-after': '0' }); else send(res, 200, { object: 'page', id: 'p1' }); });
    try {
        const r = await makeClient(port, { logs }).pages.update({ page_id: 'p1', properties: {} });
        assert.equal(r.id, 'p1');
        assert.equal(hits, 2);
        assert.match(logs[0], /rate limited \(429\)/);
    } finally { server.close(); }
});

test('real network: a connection cut in the middle of a write is NOT retried, and is not safe to retry', async () => {
    let hits = 0;
    const { server, port } = await listen((req, res) => { hits++; req.resume(); req.on('end', () => req.socket.destroy()); });
    try {
        const e = await rejection(makeClient(port).pages.update({ page_id: 'p1', properties: {} }));
        assert.equal(hits, 1);
        assert.equal(isSafeToRetry(e), false);
    } finally { server.close(); }
});

test('real network: a connection cut in the middle of a read IS retried', async () => {
    let hits = 0;
    const { server, port } = await listen((req, res) => { hits++; req.resume(); req.on('end', () => { if (hits === 1) req.socket.destroy(); else send(res, 200, { object: 'list', results: [] }); }); });
    try {
        const r = await makeClient(port).dataSources.query({ data_source_id: 'ds1' });
        assert.equal(r.object, 'list');
        assert.equal(hits, 2);
    } finally { server.close(); }
});

test('real network: a 503 on a write comes back once as an error; on a read it is retried', async () => {
    let hits = 0;
    const { server, port } = await listen((req, res) => { hits++; req.resume(); req.on('end', () => {
        if (req.url.endsWith('/query') && hits > 1) send(res, 200, { object: 'list', results: [] });
        else send(res, 503, { object: 'error', status: 503, code: 'service_unavailable', message: 'busy' }); }); });
    try {
        const e = await rejection(makeClient(port).pages.update({ page_id: 'p1', properties: {} }));
        assert.equal(e.code, 'service_unavailable');
        assert.equal(hits, 1);
        hits = 0;
        const r = await makeClient(port).dataSources.query({ data_source_id: 'ds1' });
        assert.equal(r.object, 'list');
        assert.equal(hits, 2);
    } finally { server.close(); }
});
