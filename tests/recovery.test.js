require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { Status } = require('discord.js');

process.env.MONITOR_NO_MAIN = '1';
const { shouldRestart } = require('../scripts/monitor');
const { startHealth } = require('../shared/health/health');

const realSetInterval = global.setInterval;
global.setInterval = (...args) => realSetInterval(...args).unref();
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
function fakeClient(status) {
    const client = new EventEmitter();
    client.ws = { shards: new Map([[0, { status }]]) };
    return client;
}

test('health: exits when a shard stays disconnected, not while it is ready', async (t) => {
    t.mock.method(console, 'error', () => {});
    const client = fakeClient(Status.Ready);
    const codes = [];
    const timer = startHealth(client, { beat() {}, stop: c => codes.push(c), heartbeatMs: 5, limitMs: 30 });
    await wait(60);
    assert.deepEqual(codes, []);
    client.ws.shards.get(0).status = Status.Connecting;
    await wait(80);
    clearInterval(timer);
    assert.equal(codes[0], 1);
});

test('health: a permanent disconnect exits at once', (t) => {
    t.mock.method(console, 'error', () => {});
    const client = fakeClient(Status.Ready);
    const codes = [];
    clearInterval(startHealth(client, { beat() {}, stop: c => codes.push(c) }));
    client.emit('shardDisconnect', { code: 4004 });
    assert.deepEqual(codes, [1]);
});

const proc = (extra) => ({ pid: 7, status: 'online', startedAt: 0, ...extra });

test('monitor: a stale heartbeat restarts the bot, a fresh one does not', () => {
    const now = 1_000_000;
    assert.equal(shouldRestart({ proc: proc(), beat: { pid: 7, at: now - 1000 }, now, staleMs: 180000 }), false);
    assert.equal(shouldRestart({ proc: proc(), beat: { pid: 7, at: now - 200000 }, now, staleMs: 180000 }), true);
});

test('monitor: a newly started process is given time, and a stopped one is left alone', () => {
    const now = 1_000_000;
    const old = { pid: 1, at: 0 };
    assert.equal(shouldRestart({ proc: proc({ startedAt: now - 5000 }), beat: old, now, staleMs: 180000 }), false);
    assert.equal(shouldRestart({ proc: proc({ status: 'stopped' }), beat: old, now, staleMs: 180000 }), false);
});

test('shutdown waits for tracked work before exiting', async () => {
    const { track, shutdown } = require('../shared/health/shutdown');
    const order = [];
    track(async () => { await wait(30); order.push('work done'); })();
    await shutdown(0, {}, { exit: () => order.push('exit') });
    assert.deepEqual(order, ['work done', 'exit']);
});

test('reward lines: an interrupted line is not paid again without a warning', async () => {
    const paid = [];
    const notionPath = require.resolve('../features/league/notion');
    require.cache[notionPath] = { id: notionPath, filename: notionPath, loaded: true, exports: { adjustCharacterNumber: async (...a) => paid.push(a) } };
    const { applyReportLines } = require('../features/league/quests/reportAppliers');
    const entry = { id: 'X', payload: { lines: [{ type: 'rep', characterPageId: 'c', payload: { amount: 1 } }] } };

    const saved = [];
    await applyReportLines(entry, { save: () => saved.push(entry.payload.lines[0].applyStatus) });
    assert.deepEqual(saved, ['applying', 'applied']);

    entry.payload.lines[0].applyStatus = 'applying';   // what is on disk after a stop mid-write
    const again = await applyReportLines(entry);
    assert.equal(paid.length, 1);
    assert.equal(again.failed[0].mayHaveSaved, true);
});

test('single grant: approving after a stop mid-write warns first and does not pay', async (t) => {
    const stub = (p, exports) => { const id = require.resolve(p); require.cache[id] = { id, filename: id, loaded: true, exports }; };
    const entry = { id: 'AB', type: 'reputation', applying: '2026-12-25T00:00:00Z', target: {}, payload: { amount: 5 } };
    let paid = 0;
    stub('../features/league/pendingActions', { getById: () => entry, removeById() {}, updateById: (_id, fn) => fn(entry) });
    stub('../features/league/notion', { adjustCharacterNumber: async () => { paid++; } });
    stub('../features/league/adminLog', { sendAdminLog: async () => {} });
    t.mock.method(console, 'warn', () => {});
    const { handleApprove } = require('../features/league/grants/pendingApprovals/approve');
    let reply;
    const interaction = { options: { getString: () => 'AB' }, user: { id: '1' }, deferReply: async () => {}, editReply: async (r) => { reply = r.content; } };

    await handleApprove(interaction);
    assert.equal(paid, 0);
    assert.match(reply, /may already be applied/);
    entry.dm = { discordId: '2' };
    await handleApprove(interaction);
    assert.equal(paid, 1);
});

test('activation: a run that was interrupted today runs again on startup', async (t) => {
    const stub = (p, exports) => { const id = require.resolve(p); require.cache[id] = { id, filename: id, loaded: true, exports }; };
    const today = require('../features/games/istTime').istDateStr();
    const data = { activationTime: '00:00', lastRunDate: today, runningDate: today, queue: [{ uid: 'g', title: 'G', addedAt: 0 }] };
    const done = [];
    stub('../features/games/activation/activationQueue', {
        getQueue: () => data,
        getLastRunDate: () => data.lastRunDate,
        claimRunForDate: (d) => data.lastRunDate !== d && Boolean(data.lastRunDate = d),
        releaseRunForDate: () => { data.lastRunDate = null; },
        finishRun: () => { data.runningDate = null; },
        completeQueueEntries: (uids) => done.push(...uids),
    });
    stub('../shared/data-access/cache', { getCachedGames: async () => [{ uid: 'g', title: 'G', activate: true }], invalidateCache() {} });
    stub('../shared/notion/games', {});
    stub('../features/games/announcementHelper', {});
    t.mock.method(console, 'log', () => {});
    t.mock.method(global, 'setInterval', () => 0);
    const sent = [];
    let ready;
    require('../features/games/activation/scheduler').init({
        once: (_e, fn) => { ready = fn; },
        channels: { cache: { get: () => ({ send: async (m) => sent.push(m) }) } },
    });
    await ready();
    assert.deepEqual(done, ['g']);
    assert.match(String(sent[0]), /interrupted/);
});
