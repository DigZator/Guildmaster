// Pins how each expiring in-memory session store behaves (what it forgets, when, and what "nothing there" looks like).
// Written against the hand-written stores first and kept after they moved onto shared/utilities/ttlStore.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');

const MIN = 60_000;

// name, module, how to call it, the lifetime, and what a missing entry looks like
const STORES = [
    { name: 'shop sell sessions', mod: '../features/league/shop/sellSessions', ttl: 1 * MIN, nothing: null,
        api: (m) => ({ set: m.setPendingSell, get: m.getPendingSell, drop: m.clearPendingSell }) },
    { name: 'shop buy sessions', mod: '../features/league/shop/buySessions', ttl: 1 * MIN, nothing: null,
        api: (m) => ({ set: m.setPendingBuy, get: m.getPendingBuy, drop: m.clearPendingBuy }) },
    { name: 'pending manual items', mod: '../features/league/pendingManualItems', ttl: 5 * MIN, nothing: null,
        api: (m) => ({ set: m.setPendingManualItem, get: m.getPendingManualItem, drop: m.clearPendingManualItem }) },
    { name: 'edit game sessions', mod: '../features/games/editGameSession', ttl: 10 * MIN, nothing: undefined,
        api: (m) => ({ set: m.set, get: m.get, has: m.has, drop: m.remove }) },
    { name: 'memorial drafts', mod: '../features/theLongRest/memorialDrafts', ttl: 30 * MIN, nothing: undefined,
        api: (m) => ({ set: m.set, get: m.get, has: m.has, drop: m.delete, dropReturnsBoolean: true }) },
];

for (const s of STORES) {
    const fresh = () => { const p = require.resolve(s.mod); delete require.cache[p]; return s.api(require(s.mod)); };

    test(`${s.name}: remembers an entry and gives back the same object`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            const data = { a: 1 };
            api.set('u1', data);
            assert.equal(api.get('u1'), data);
            if (api.has) assert.equal(api.has('u1'), true);
        } finally { clock.restore(); }
    });

    test(`${s.name}: an unknown user gets the store's own "nothing" value`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            assert.strictEqual(api.get('nobody'), s.nothing);
            if (api.has) assert.equal(api.has('nobody'), false);
        } finally { clock.restore(); }
    });

    test(`${s.name}: forgets at exactly the lifetime, not before`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            api.set('u1', { a: 1 });
            clock.advance(s.ttl - 1);
            assert.notStrictEqual(api.get('u1'), s.nothing);
            clock.advance(1);
            assert.strictEqual(api.get('u1'), s.nothing);
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });

    test(`${s.name}: setting again restarts the clock and replaces the data`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            api.set('u1', { v: 1 });
            clock.advance(s.ttl - 10);
            const second = { v: 2 };
            api.set('u1', second);
            clock.advance(s.ttl - 10);          // the first clock would have run out by now
            assert.equal(api.get('u1'), second);
            clock.advance(10);
            assert.strictEqual(api.get('u1'), s.nothing);
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });

    test(`${s.name}: dropping removes the entry and its pending timer`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            api.set('u1', { a: 1 });
            assert.equal(clock.pending(), 1);
            api.drop('u1');
            assert.strictEqual(api.get('u1'), s.nothing);
            assert.equal(clock.pending(), 0);
            // a new entry made after the drop must not be cut short by the old timer
            const again = { b: 2 };
            api.set('u1', again);
            clock.advance(s.ttl - 1);
            assert.equal(api.get('u1'), again);
        } finally { clock.restore(); }
    });

    test(`${s.name}: dropping something that is not there is harmless`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            const r = api.drop('nobody');
            if (api.dropReturnsBoolean) assert.equal(r, false);
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });

    test(`${s.name}: users are independent`, () => {
        const clock = installFakeClock();
        try {
            const api = fresh();
            api.set('u1', { n: 1 });
            clock.advance(s.ttl / 2);
            api.set('u2', { n: 2 });
            clock.advance(s.ttl / 2);                       // u1 is due now, u2 has half its life left
            assert.strictEqual(api.get('u1'), s.nothing);
            assert.deepEqual(api.get('u2'), { n: 2 });
            api.drop('u2');
            assert.strictEqual(api.get('u2'), s.nothing);
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });
}

test('memorial drafts: delete says whether something was there', () => {
    const clock = installFakeClock();
    try {
        const p = require.resolve('../features/theLongRest/memorialDrafts'); delete require.cache[p];
        const m = require('../features/theLongRest/memorialDrafts');
        m.set('u1', { x: 1 });
        assert.equal(m.delete('u1'), true);
        assert.equal(m.delete('u1'), false);
    } finally { clock.restore(); }
});

test('edit game sessions: remove returns nothing, set returns nothing', () => {
    const clock = installFakeClock();
    try {
        const p = require.resolve('../features/games/editGameSession'); delete require.cache[p];
        const m = require('../features/games/editGameSession');
        assert.equal(m.set('u1', { x: 1 }), undefined);
        assert.equal(m.remove('u1'), undefined);
    } finally { clock.restore(); }
});
