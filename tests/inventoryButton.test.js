// /league inv: the first page is sent, the page buttons turn the pages, and an unknown message says "Session expired".
// The code read module.exports.inventorySessions, which nothing defined, so every /league inv threw right after sending page one.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');

const notionPath = require.resolve('../features/league/notion');
require.cache[notionPath] = { id: notionPath, filename: notionPath, loaded: true, exports: {
    getActiveCharacter: async () => ({ id: 'c1', properties: { 'Character Name': { title: [{ plain_text: 'Bob' }] } } }),
    getCharacterInventory: async () => Array.from({ length: 30 }, (_, i) => ({ properties: { 'Item Name': { title: [{ plain_text: `Item${i}` }] } } })),
} };
const button = require('../features/league/inventory/button');

function fakeInteraction(extra = {}) {
    const calls = [];
    const message = { id: 'm1', edits: [], async edit(x) { this.edits.push(x); } };
    return Object.assign({
        user: { id: 'u1' }, calls, message,
        async deferReply() {}, async deferUpdate() {},
        async editReply(x) { calls.push(x); return this.message; },
    }, extra);
}
const footer = (call) => call.embeds[0].data.footer.text;

test('inventory: /league inv sends page 1 of 3 with page buttons and does not throw', async () => {
    const clock = installFakeClock();
    try {
        const i = fakeInteraction();
        await button.sendInventory(i);
        assert.equal(i.calls.length, 1);
        assert.match(footer(i.calls[0]), /^Page 1 of 3 · 30 item\(s\) total$/);
        assert.equal(i.calls[0].components.length, 1);
        assert.equal(clock.pending(), 1);
    } finally { clock.restore(); }
});

test('inventory: Next and Previous turn the pages and restart the 10 minute clock', async () => {
    const clock = installFakeClock();
    try {
        const first = fakeInteraction();
        await button.sendInventory(first);
        const next = fakeInteraction({ customId: 'inv_next_0_init', message: first.message });
        await button.prefix.inv_next_(next);
        assert.match(footer(next.calls[0]), /^Page 2 of 3/);
        clock.advance(10 * 60_000 - 1);
        assert.deepEqual(first.message.edits, []);
        const prev = fakeInteraction({ customId: 'inv_prev_1_m1', message: first.message });
        await button.prefix.inv_prev_(prev);
        assert.match(footer(prev.calls[0]), /^Page 1 of 3/);
        clock.advance(10 * 60_000 - 1);
        assert.deepEqual(first.message.edits, []);       // the press restarted the clock
        clock.advance(1);
        assert.deepEqual(first.message.edits, [{ components: [] }]);
        assert.equal(clock.pending(), 0);
    } finally { clock.restore(); }
});

test('inventory: a button on a message the bot does not know says the session expired', async () => {
    const i = fakeInteraction({ customId: 'inv_next_0_x', message: { id: 'unknown' } });
    await button.prefix.inv_next_(i);
    assert.deepEqual(i.calls, [{ content: '❌ Session expired.', components: [] }]);
});
