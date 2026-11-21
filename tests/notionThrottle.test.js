require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');
const { createThrottle } = require('../shared/notion/throttle');

// resolves are recorded with the virtual time they happened at
function setup(opts) {
    const clock = installFakeClock();
    const t = createThrottle({ now: clock.now, ...opts });
    const log = [];
    const ask = (label) => t.acquire().then(() => log.push([label, clock.now()]), (e) => log.push([label, e.code]));
    return { clock, t, log, ask };
}
const flush = () => new Promise(r => setImmediate(r));

test('throttle: a burst goes straight through, then requests are spaced at the average rate', async () => {
    const { clock, log, ask } = setup({ ratePerSec: 2, burst: 2 });        // one slot every 500 ms
    try {
        ['a', 'b', 'c', 'd'].forEach(ask);
        await flush();
        assert.deepEqual(log, [['a', 0], ['b', 0]]);
        clock.advance(500); await flush();
        assert.deepEqual(log.slice(2), [['c', 500]]);
        clock.advance(500); await flush();
        assert.deepEqual(log.slice(3), [['d', 1000]]);
    } finally { clock.restore(); }
});

test('throttle: requests leave in the order they arrived', async () => {
    const { clock, log, ask } = setup({ ratePerSec: 1, burst: 1 });
    try {
        ['a', 'b', 'c'].forEach(ask);
        await flush();
        for (let i = 0; i < 3; i++) { clock.advance(1000); await flush(); }
        assert.deepEqual(log.map(l => l[0]), ['a', 'b', 'c']);
        assert.deepEqual(log.map(l => l[1]), [0, 1000, 2000]);
    } finally { clock.restore(); }
});

test('throttle: after a quiet spell the burst is available again, and no more than the burst', async () => {
    const { clock, log, ask } = setup({ ratePerSec: 2, burst: 2 });
    try {
        ask('a'); ask('b'); await flush();
        clock.advance(10_000);
        ['c', 'd', 'e'].forEach(ask); await flush();
        assert.deepEqual(log.map(l => l[0]), ['a', 'b', 'c', 'd']);   // e has to wait
        clock.advance(500); await flush();
        assert.equal(log.at(-1)[0], 'e');
    } finally { clock.restore(); }
});

test('throttle: the default is 3 per second with a burst of 3', async () => {
    const clock = installFakeClock();
    try {
        const t = createThrottle({ now: clock.now });
        let done = 0;
        for (let i = 0; i < 4; i++) t.acquire().then(() => done++);
        await flush();
        assert.equal(done, 3);
        clock.advance(333); await flush();
        assert.equal(done, 3);
        clock.advance(1); await flush();
        assert.equal(done, 4);
    } finally { clock.restore(); }
});

test('throttle: the defaults refuse past 20 seconds of queue and cap a pause at 15 seconds', async () => {
    const clock = installFakeClock();
    try {
        const t = createThrottle({ now: clock.now });
        const results = [];
        for (let i = 0; i < 70; i++) t.acquire().then(() => results.push('ok'), () => results.push('busy'));
        await flush();
        // 3 at once, then one every 333 ms: the 20 s limit lets through about 3 + 60 and refuses the rest
        const refused = results.filter(r => r === 'busy').length;
        assert.ok(refused >= 5 && refused <= 8, `refused ${refused}`);
        const p = createThrottle({ now: clock.now });
        p.pauseFor(120_000);
        let started = false; p.acquire().then(() => { started = true; });
        clock.advance(14_999); await flush(); assert.equal(started, false);   // capped at 15 s, and not refused
        clock.advance(1); await flush(); assert.equal(started, true);
    } finally { clock.restore(); }
});

test('throttle: a request that would wait too long is refused, sends nothing, and does not use up a slot', async () => {
    const { clock, log, ask, t } = setup({ ratePerSec: 1, burst: 1, maxWaitMs: 2500 });
    try {
        ['a', 'b', 'c', 'd'].forEach(ask);           // waits 0, 1000, 2000, 3000
        await flush();
        assert.deepEqual(log, [['a', 0], ['d', 'notion_busy']]);
        clock.advance(2000); await flush();
        assert.deepEqual(log.map(l => l[0]), ['a', 'd', 'b', 'c']);
        ask('e'); await flush();                      // the refused one left no gap: e is next after c
        clock.advance(1000); await flush();
        assert.deepEqual(log.at(-1), ['e', 3000]);
        assert.ok(t);
    } finally { clock.restore(); }
});

test('throttle: pauseFor holds later requests back, capped, and never shortens an earlier pause', async () => {
    const { clock, log, ask, t } = setup({ ratePerSec: 100, burst: 100, maxPauseMs: 5000 });
    try {
        t.pauseFor(2000); t.pauseFor(500);
        ask('a'); await flush();
        assert.deepEqual(log, []);
        clock.advance(1999); await flush();
        assert.deepEqual(log, []);
        clock.advance(1); await flush();
        assert.deepEqual(log, [['a', 2000]]);
        t.pauseFor(60_000);                           // capped at 5 s
        ask('b'); await flush();
        clock.advance(4999); await flush();
        assert.equal(log.length, 1);
        clock.advance(1); await flush();
        assert.deepEqual(log.at(-1), ['b', 7000]);
    } finally { clock.restore(); }
});
