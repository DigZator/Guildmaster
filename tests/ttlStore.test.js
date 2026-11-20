require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { installFakeClock } = require('./helpers/fakeClock');
const { createTtlStore } = require('../shared/utilities/ttlStore');

test('ttlStore: set, get, has, delete', () => {
    const clock = installFakeClock();
    try {
        const s = createTtlStore({ ttlMs: 1000 });
        assert.equal(s.get('a'), undefined);
        assert.equal(s.has('a'), false);
        s.set('a', 1);
        assert.equal(s.get('a'), 1);
        assert.equal(s.has('a'), true);
        assert.equal(s.delete('a'), true);
        assert.equal(s.delete('a'), false);
        assert.equal(clock.pending(), 0);
    } finally { clock.restore(); }
});

test('ttlStore: forgets at exactly ttlMs and leaves no timer', () => {
    const clock = installFakeClock();
    try {
        const s = createTtlStore({ ttlMs: 1000 });
        s.set('a', 1);
        clock.advance(999);
        assert.equal(s.has('a'), true);
        clock.advance(1);
        assert.equal(s.has('a'), false);
        assert.equal(clock.pending(), 0);
    } finally { clock.restore(); }
});

test('ttlStore: a second set restarts the clock, and two stores do not share entries', () => {
    const clock = installFakeClock();
    try {
        const s = createTtlStore({ ttlMs: 1000 });
        const t = createTtlStore({ ttlMs: 1000 });
        s.set('a', 1);
        clock.advance(900);
        s.set('a', 2);
        clock.advance(900);
        assert.equal(s.get('a'), 2);
        assert.equal(t.has('a'), false);
        clock.advance(100);
        assert.equal(s.has('a'), false);
    } finally { clock.restore(); }
});

test('expiryTimers: runs the callback after ttlMs, restarts on a second schedule, forgets itself first', async () => {
    const { createExpiryTimers } = require('../shared/utilities/expiryTimers');
    const clock = installFakeClock();
    try {
        const t = createExpiryTimers({ ttlMs: 1000 });
        const ran = [];
        t.schedule('a', () => ran.push('first'));
        assert.equal(t.pending(), 1);
        clock.advance(900);
        t.schedule('a', () => ran.push('second'));
        clock.advance(900);
        assert.deepEqual(ran, []);
        clock.advance(100);
        assert.deepEqual(ran, ['second']);
        assert.equal(clock.pending(), 0);
        assert.equal(t.pending(), 0);   // it forgot the key before running the callback
    } finally { clock.restore(); }
});
