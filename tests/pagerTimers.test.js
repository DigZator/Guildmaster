// Pins the 10 minute "take the buttons off the message" timers of the paged messages: shop browse, shop search,
// starter items and (in inventoryButton.test.js) the inventory. Written against the hand-written timers first.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');

const MIN = 60_000;
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };

stub('../features/league/shop/index', { buildShopEmbed: () => ({ kind: 'shop' }), buildMarketEmbed: () => ({ kind: 'market' }) });
stub('../features/league/notion', {});
let step = { type: 'chooseOption', source: 'class', options: [{ optionKey: 'A', entries: [{ kind: 'gold', cp: 1000 }] }, { optionKey: 'B', entries: [] }] };
stub('../features/league/starterItems/equipmentFlow', { currentStep: () => step, applyPick: () => {}, buildInitialSession: () => ({}), isComplete: () => false });

const browse = require('../features/league/shop/buttons/browse');
const search = require('../features/league/shop/buttons/search');
const starter = require('../features/league/starterItems/buttons');

function fakeInteraction(id, extra = {}) {
    const message = { id, edits: [], failEdit: false, async edit(x) { this.edits.push(x); if (this.failEdit) throw new Error('Unknown Message'); } };
    return Object.assign({ message, calls: [], async deferUpdate() {}, async editReply(x) { this.calls.push(x); return this.message; } }, extra);
}
const many = (n) => Array.from({ length: n }, (_, i) => ({ code: `C${i}`, name: `N${i}`, price: 1 }));

const PAGERS = [
    { name: 'shop browse', start: (i) => browse.sendPaged(i, 'shopbrowse', many(30), {}), turn: 'shopbrowse_next_', handler: browse.prefix.shopbrowse_next_, one: (i) => browse.sendPaged(i, 'shopbrowse', many(3), {}) },
    { name: 'market browse', start: (i) => browse.sendPaged(i, 'marketbrowse', many(30), {}), turn: 'marketbrowse_next_', handler: browse.prefix.marketbrowse_next_, one: null },
    { name: 'shop search', start: (i) => search.sendResults(i, 'sword', many(30)), turn: 'shopsearch_next_', handler: search.prefix.shopsearch_next_, one: (i) => search.sendResults(i, 'sword', many(3)) },
];

for (const p of PAGERS) {
    test(`${p.name}: takes the buttons off after exactly 10 minutes`, async () => {
        const clock = installFakeClock();
        try {
            const i = fakeInteraction('m1');
            await p.start(i);
            assert.equal(clock.pending(), 1);
            clock.advance(10 * MIN - 1);
            assert.deepEqual(i.message.edits, []);
            clock.advance(1);
            assert.deepEqual(i.message.edits, [{ components: [] }]);
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });

    test(`${p.name}: turning a page restarts the clock`, async () => {
        const clock = installFakeClock();
        try {
            const i = fakeInteraction('m1');
            await p.start(i);
            clock.advance(9 * MIN);
            const press = fakeInteraction('m1', { customId: `${p.turn}0_init`, message: i.message });
            await p.handler(press);
            assert.equal(press.calls.length, 1);
            assert.equal(clock.pending(), 1);
            clock.advance(9 * MIN);
            assert.deepEqual(i.message.edits, []);
            clock.advance(1 * MIN);
            assert.deepEqual(i.message.edits, [{ components: [] }]);
        } finally { clock.restore(); }
    });

    test(`${p.name}: a failing edit is swallowed and the session stays usable`, async () => {
        const clock = installFakeClock();
        try {
            const i = fakeInteraction('m1');
            i.message.failEdit = true;
            await p.start(i);
            clock.advance(10 * MIN);
            await Promise.resolve();
            const press = fakeInteraction('m1', { customId: `${p.turn}0_init`, message: i.message });
            await p.handler(press);
            assert.notDeepEqual(press.calls[0], { content: '❌ Session expired.', components: [] });
        } finally { clock.restore(); }
    });

    test(`${p.name}: two messages have independent clocks`, async () => {
        const clock = installFakeClock();
        try {
            const a = fakeInteraction('a'); const b = fakeInteraction('b');
            await p.start(a);
            clock.advance(5 * MIN);
            await p.start(b);
            clock.advance(5 * MIN);
            assert.equal(a.message.edits.length, 1);
            assert.equal(b.message.edits.length, 0);
            clock.advance(5 * MIN);
            assert.equal(b.message.edits.length, 1);
        } finally { clock.restore(); }
    });

    if (p.one) test(`${p.name}: a single page sets no timer`, async () => {
        const clock = installFakeClock();
        try {
            await p.one(fakeInteraction('m1'));
            assert.equal(clock.pending(), 0);
        } finally { clock.restore(); }
    });
}

test('starter items: after 10 minutes the session is forgotten and the buttons come off, in that order', async () => {
    const clock = installFakeClock();
    try {
        const i = fakeInteraction('s1');
        const session = { id: 1 };
        await starter.renderStep(i, session);
        assert.equal(starter.__sessions.get('s1'), session);
        assert.equal(clock.pending(), 1);
        clock.advance(10 * MIN - 1);
        assert.equal(starter.__sessions.has('s1'), true);
        clock.advance(1);
        assert.equal(starter.__sessions.has('s1'), false);
        assert.deepEqual(i.message.edits, [{ components: [] }]);
        assert.equal(clock.pending(), 0);
    } finally { clock.restore(); }
});

test('starter items: rendering the next step restarts the clock; a failing edit is swallowed', async () => {
    const clock = installFakeClock();
    try {
        const i = fakeInteraction('s1');
        i.message.failEdit = true;
        await starter.renderStep(i, {});
        clock.advance(9 * MIN);
        await starter.renderStep(fakeInteraction('s1', { message: i.message }), {});
        assert.equal(clock.pending(), 1);
        clock.advance(9 * MIN);
        assert.deepEqual(i.message.edits, []);
        clock.advance(1 * MIN);
        assert.equal(i.message.edits.length, 1);
        assert.equal(starter.__sessions.has('s1'), false);
    } finally { clock.restore(); }
});
