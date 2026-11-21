// Pins how the quest report applier retries a reward line. A retry runs the whole applier again (read the gold, add the
// amount, write it), so retrying after a write that actually landed would pay twice: only failures that cannot have been
// applied may be retried. The first group of tests passed on the old code; the last ones are the change.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');

const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const goldCalls = [];
let goldPlan = [];   // one outcome per call: an Error to throw, or null to succeed
stub('../features/league/notion', {
    adjustCharacterNumber: async (page, field, amount) => { goldCalls.push([page, field, amount]); const outcome = goldPlan.shift(); if (outcome) throw outcome; },
    createInventoryItem: async () => {}, getActiveCharacter: async () => null,
});
stub('../features/league/milestones', { applyMilestones: async () => {} });
const { withRetry, applyReportLines } = require('../features/league/quests/reportAppliers');

const err = (code, message = code) => Object.assign(new Error(message), { code });
const flush = () => new Promise(r => setImmediate(r));
// waits for a promise but turns "still waiting for a retry timer" into a plain failure instead of a hung test
async function settle(p) {
    const r = await Promise.race([p.then(v => ({ v }), e => ({ e })), new Promise(res => setImmediate(() => setImmediate(() => res({ hung: true }))))]);
    if (r.hung) assert.fail('still waiting: it is waiting to try again, but it should not');
    if (r.e) throw r.e;
    return r.v;
}
// runs withRetry on a fake clock; steps = how long to wait between attempts
async function run(fn, opts, steps = []) {
    const clock = installFakeClock();
    try {
        const p = withRetry(fn, opts); const settled = p.then(v => ({ v }), e => ({ e }));
        await flush();
        const waits = [];
        for (const s of steps) { waits.push(clock.pending()); clock.advance(s); await flush(); }
        const out = await Promise.race([settled, new Promise(res => setImmediate(() => setImmediate(() => res({ hung: true }))))]);
        return { out, waits, pending: clock.pending() };
    } finally { clock.restore(); }
}

test('withRetry: a success comes back at once, with nothing waited for', async () => {
    let n = 0;
    const r = await run(async () => { n++; return 'ok'; });
    assert.deepEqual(r.out, { v: 'ok' });
    assert.equal(n, 1);
    assert.equal(r.pending, 0);
});

test('withRetry: a rate limit is retried, waiting 500 ms then 1000 ms, and the third try can succeed', async () => {
    let n = 0;
    const r = await run(async () => { n++; if (n < 3) throw err('rate_limited'); return 'ok'; }, undefined, [499]);
    assert.equal(n, 1);                         // still waiting at 499 ms
    const clock = installFakeClock();
    try {
        n = 0;
        const p = withRetry(async () => { n++; if (n < 3) throw err('rate_limited'); return 'ok'; }).then(v => ({ v }));
        await flush();
        clock.advance(499); await flush(); assert.equal(n, 1);
        clock.advance(1); await flush(); assert.equal(n, 2);
        clock.advance(999); await flush(); assert.equal(n, 2);      // the second wait is 1000 ms, not 500
        clock.advance(1); await flush(); assert.equal(n, 3);
        assert.deepEqual(await p, { v: 'ok' });
    } finally { clock.restore(); }
    assert.ok(r);
});

test('withRetry: after 3 tries of a retryable error the last error is thrown, with no wait after the last try', async () => {
    let n = 0; const errors = [err('rate_limited', 'one'), err('rate_limited', 'two'), err('rate_limited', 'three')];
    const r = await run(async () => { throw errors[n++]; }, undefined, [500, 1000]);
    assert.equal(r.out.e, errors[2]);
    assert.equal(n, 3);
    assert.equal(r.pending, 0);
});

test('withRetry: the number of tries and the wait can be set', async () => {
    let n = 0;
    const r = await run(async () => { n++; throw err('rate_limited'); }, { attempts: 2, backoffMs: 50 }, [50]);
    assert.equal(n, 2);
    assert.equal(r.out.e.code, 'rate_limited');
});

test('withRetry: a connection that was never made is retried like a rate limit', async () => {
    let n = 0;
    const never = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    const r = await run(async () => { n++; if (n === 1) throw never; return 'ok'; }, undefined, [500]);
    assert.deepEqual(r.out, { v: 'ok' });
    assert.equal(n, 2);
});

// ── the change: an error that may have been applied is not run again ──────
test('withRetry: an error that might mean the write landed is thrown at once, not run again', async () => {
    for (const e of [err('request_timeout'), err('internal_server_error'), err('service_unavailable'), err('validation_error'), err('object_not_found'),
        Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }), new Error('plain')]) {
        let n = 0;
        const r = await run(async () => { n++; throw e; });
        assert.equal(r.out.e, e);
        assert.equal(n, 1, `${e.code ?? e.message}`);
        assert.equal(r.pending, 0);
    }
});

test('applyReportLines: a gold line whose write may have landed is marked failed after ONE try, never paid twice', async () => {
    goldCalls.length = 0; goldPlan = [err('request_timeout', 'Notion timed out'), null, null];
    const clock = installFakeClock();
    try {
        const entry = { id: 'e1', payload: { lines: [{ type: 'gold', characterPageId: 'c1', payload: { amount: 50 } }] } };
        const p = applyReportLines(entry); await flush();
        const out = await settle(p);
        assert.equal(goldCalls.length, 1);
        assert.equal(out.failed.length, 1);
        assert.equal(entry.payload.lines[0].applyStatus, 'failed');
        assert.equal(entry.payload.lines[0].applyError, 'Notion timed out');
        assert.equal(out.allResolved, false);
    } finally { clock.restore(); }
});

test('applyReportLines: a rate-limited gold line is retried and then applied; an applied line is not applied again', async () => {
    goldCalls.length = 0; goldPlan = [err('rate_limited'), null];
    const clock = installFakeClock();
    try {
        const entry = { id: 'e2', payload: { lines: [
            { type: 'gold', characterPageId: 'c1', payload: { amount: 10 } },
            { type: 'gold', characterPageId: 'c2', payload: { amount: 20 }, applyStatus: 'applied', applyResult: 'done' },
        ] } };
        const p = applyReportLines(entry); await flush();
        clock.advance(500); await flush();
        const out = await settle(p);
        assert.deepEqual(goldCalls.map(c => c[0]), ['c1', 'c1']);      // c1 twice (rate limited, then applied), c2 never touched
        assert.equal(out.applied.length, 2);
        assert.equal(entry.payload.lines[0].applyStatus, 'applied');
        assert.equal(out.allResolved, true);
    } finally { clock.restore(); }
});

test('applyReportLines: re-applying after a failure only runs the lines that failed', async () => {
    goldCalls.length = 0; goldPlan = [err('validation_error', 'bad value')];
    const clock = installFakeClock();
    try {
        const entry = { id: 'e3', payload: { lines: [
            { type: 'gold', characterPageId: 'c1', payload: { amount: 5 } },
            { type: 'gold', characterPageId: 'c2', payload: { amount: 7 } },
        ] } };
        let p = applyReportLines(entry); await flush();
        let out = await settle(p);
        assert.deepEqual(out.failed.map(l => l.characterPageId), ['c1']);
        assert.deepEqual(out.applied.map(l => l.characterPageId), ['c2']);
        goldCalls.length = 0; goldPlan = [null];
        p = applyReportLines(entry); await flush();
        out = await settle(p);
        assert.deepEqual(goldCalls.map(c => c[0]), ['c1']);            // c2 was already applied and is not paid again
        assert.equal(out.allResolved, true);
    } finally { clock.restore(); }
});
